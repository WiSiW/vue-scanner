#!/usr/bin/env node

import { Command } from 'commander';
import * as path from 'path';
import * as fs from 'fs-extra';
import chalk from 'chalk';
import { scanProject } from './scanner';
import { analyzeFile } from './project-analyzer';
import { analyzeRouterFile } from './router-analyzer';
import {
  createDependencyGraph,
  addEdge,
  getNodeId,
  ensureNode,
} from './dependency-graph';
import { generateJsonOutput } from './output/json-output';
import { generateHtmlReport } from './output/html-generator';
import { detectCycles } from './analyzer/cycle-detector';
import { findUnusedComponents } from './analyzer/unused-detector';
import { computeLevelStats } from './analyzer/level-stats';
import { DependencyGraph, ComponentNode } from './types';

const program = new Command();

program.name('vue-scanner').description('基于 AST 的 Vue 文件分析引擎').version('1.0.0');

program
  .command('scan')
  .description('扫描项目并生成依赖分析报告')
  .requiredOption('-r, --root <path>', '项目根目录')
  .option('-o, --out <path>', '输出目录', './output')
  .action(async (options) => {
    const root = path.resolve(options.root);
    const outDir = path.resolve(options.out);

    console.log(chalk.blue(`扫描目录: ${root}`));

    if (!(await fs.pathExists(root))) {
      console.error(chalk.red('根目录不存在'));
      process.exit(1);
    }

    const { files } = scanProject(root);
    console.log(chalk.green(`发现 ${files.length} 个 Vue 文件`));

    const graph = createDependencyGraph();

    // Analyze Vue files
    for (const file of files) {
      const result = await analyzeFile(file, root);
      const node = ensureNode(graph, file);

      for (const imp of result.imports) {
        node.imports.push(imp);
        addEdge(graph, file, imp, 'import');
      }
    }

    // Analyze template component references and resolve to file paths
    const importIndex = buildImportIndex(graph);
    for (const file of files) {
      const content = await fs.readFile(file, 'utf-8');
      const { template, script, scriptSetup } = await import('./vue-parser').then((m) =>
        m.parseVueFile(content)
      );
      const { parseTemplateComponents } = await import('./template-parser');
      const { components } = parseTemplateComponents(template);

      const code = script + '\n' + scriptSetup;
      const { parseImports } = await import('./import-parser');
      const { imports } = parseImports(code);

      const localImports = imports
        .map((imp) => {
          if (imp.startsWith('.')) {
            const dir = path.dirname(file);
            const resolved = path.resolve(dir, imp);
            const extensions = ['', '.vue', '.js', '.ts', '.jsx', '.tsx'];
            for (const ext of extensions) {
              const full = resolved + ext;
              if (fs.existsSync(full)) return full;
            }
          }
          return null;
        })
        .filter((p): p is string => !!p);

      for (const comp of components) {
        const matched = localImports.find((p) => {
          const base = path.basename(p, path.extname(p));
          return base === comp || base === comp.replace(/\.vue$/, '');
        });
        if (matched) {
          addEdge(graph, file, matched, 'component');
        } else {
          // fallback to import index (named imports)
          const fallback = importIndex.get(comp);
          if (fallback && fallback !== file) {
            addEdge(graph, file, fallback, 'component');
          }
        }
      }
    }

    // Analyze router files
    const routerFiles = files.filter((f) =>
      f.toLowerCase().includes('router')
    );
    // also scan non-vue router files
    const tsRouterPattern = path.posix.join(root.replace(/\\/g, '/'), '**/router/**/*.{ts,js}');
    const tsRouterFiles = (await import('glob')).sync(tsRouterPattern, { absolute: true });
    const allRouterFiles = Array.from(new Set([...routerFiles, ...tsRouterFiles]));

    for (const routerFile of allRouterFiles) {
      if (!routerFile.endsWith('.vue') && !routerFile.endsWith('.ts') && !routerFile.endsWith('.js')) continue;
      try {
        const routes = await analyzeRouterFile(routerFile, root);
        for (const route of routes) {
          for (const comp of route.components) {
            const node = ensureNode(graph, comp);
            node.routes.push(route.path);
          }
        }
      } catch (e) {
        // ignore parse errors for non-router files
      }
    }

    // Output JSON
    await fs.ensureDir(outDir);
    const json = generateJsonOutput(graph);
    await fs.writeFile(path.join(outDir, 'graph.json'), JSON.stringify(json, null, 2), 'utf-8');

    // Output HTML
    await generateHtmlReport(graph, outDir);

    // Console summary
    const cycles = detectCycles(graph);
    const unused = findUnusedComponents(graph);
    const stats = computeLevelStats(graph);

    console.log(chalk.green('\n分析完成'));
    console.log(`总计组件: ${stats.total}`);
    console.log(`最大深度: ${stats.levels}`);
    console.log(`循环依赖: ${cycles.length} 个`);
    if (cycles.length) {
      for (const c of cycles) {
        const names = c.map((id) => graph.nodes.get(id)?.name || id).join(' -> ');
        console.log(chalk.yellow(`  ${names}`));
      }
    }
    console.log(`未使用组件: ${unused.length} 个`);
    for (const u of unused) {
      console.log(chalk.gray(`  ${u.path}`));
    }
    console.log(chalk.blue(`\n输出已保存至: ${outDir}`));
  });

function buildImportIndex(graph: DependencyGraph): Map<string, string> {
  const index = new Map<string, string>();
  for (const node of graph.nodes.values()) {
    for (const imp of node.imports) {
      const base = path.basename(imp, path.extname(imp));
      if (!index.has(base)) {
        index.set(base, imp);
      }
    }
  }
  return index;
}

program
  .command('impact')
  .description('分析删除某个组件的影响范围')
  .requiredOption('-r, --root <path>', '项目根目录')
  .requiredOption('-f, --file <path>', '目标组件路径')
  .action(async (options) => {
    const root = path.resolve(options.root);
    const target = path.resolve(options.file);

    const { files } = scanProject(root);
    const graph = createDependencyGraph();

    for (const file of files) {
      const result = await analyzeFile(file, root);
      const node = ensureNode(graph, file);
      node.imports = result.imports;
      for (const imp of result.imports) {
        addEdge(graph, file, imp, 'import');
      }
    }

    const { analyzeImpact } = await import('./analyzer/impact-analyzer');
    const nodeId = getNodeId(target);
    const impacted = analyzeImpact(graph, nodeId);

    console.log(chalk.blue(`删除影响分析: ${target}\n`));
    if (impacted.length === 0) {
      console.log(chalk.green('无影响'));
    } else {
      for (const node of impacted) {
        console.log(`  ${node.path}`);
      }
    }
  });

program
  .command('refs')
  .description('查找组件被谁引用')
  .requiredOption('-r, --root <path>', '项目根目录')
  .requiredOption('-f, --file <path>', '目标组件路径')
  .action(async (options) => {
    const root = path.resolve(options.root);
    const target = path.resolve(options.file);

    const { files } = scanProject(root);
    const graph = createDependencyGraph();

    for (const file of files) {
      const result = await analyzeFile(file, root);
      const node = ensureNode(graph, file);
      node.imports = result.imports;
      for (const imp of result.imports) {
        addEdge(graph, file, imp, 'import');
      }
    }

    const { findReferences } = await import('./analyzer/reference-finder');
    const nodeId = getNodeId(target);
    const refs = findReferences(graph, nodeId);

    console.log(chalk.blue(`组件引用分析: ${target}\n`));
    if (refs.length === 0) {
      console.log(chalk.gray('未被引用'));
    } else {
      for (const node of refs) {
        console.log(`  ↑ ${node.path}`);
      }
    }
  });

program
  .command('dataflow')
  .description('数据流分析')
  .requiredOption('-r, --root <path>', '项目根目录')
  .option('-o, --out <path>', '输出目录', './output')
  .action(async (options) => {
    const root = path.resolve(options.root);
    const outDir = path.resolve(options.out);

    console.log(chalk.blue(`数据流分析: ${root}`));

    const { analyzeProjectDataFlow } = await import('./dataflow');
    const result = await analyzeProjectDataFlow(root);

    await fs.ensureDir(outDir);
    await fs.writeFile(
      path.join(outDir, 'dataflow.json'),
      JSON.stringify(result, null, 2),
      'utf-8'
    );

    const { generateDataflowHtml } = await import('./dataflow/html-generator');
    const sources: Record<string, string> = {};
    for (const n of result.nodes) {
      if (n.path && await fs.pathExists(n.path)) {
        try { sources[n.id] = await fs.readFile(n.path, 'utf-8'); } catch {}
      }
    }
    await generateDataflowHtml(result, outDir, sources);

    console.log(chalk.green(`数据流节点: ${result.nodes.length}`));
    console.log(chalk.green(`数据流边: ${result.edges.length}`));
    console.log(chalk.blue(`输出已保存至: ${outDir}`));
  });

program.parse();
