import * as fs from 'fs-extra';
import * as path from 'path';
import { DataFlowResult, DataFlowNode, DataFlowEdge, RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import { parseImports } from '../import-parser';
import { getNodeId } from '../dependency-graph';
import { analyzeProps } from './prop-analyzer';
import { analyzeEmits } from './emit-analyzer';
import { analyzeVModel } from './vmodel-analyzer';
import { analyzePinia } from './pinia-analyzer';
import { analyzeVuex } from './vuex-analyzer';
import { analyzeProvideInject } from './provide-inject-analyzer';
import { analyzeRouterDataFlow } from './router-analyzer';
import { analyzeApi } from './api-analyzer';
import { analyzeRef } from './ref-analyzer';
import { resolveImportPath } from '../utils';
import { scanProject } from '../scanner';

export async function analyzeProjectDataFlow(root: string): Promise<DataFlowResult> {
  const { files } = scanProject(root);
  return analyzeFilesDataFlow(files, root);
}

export async function analyzeFilesDataFlow(files: string[], root: string): Promise<DataFlowResult> {
  const nodeMap = new Map<string, DataFlowNode>();
  const edges: DataFlowEdge[] = [];

  function ensureNode(filePath: string, name?: string): DataFlowNode {
    const id = getNodeId(filePath);
    if (!nodeMap.has(id)) {
      nodeMap.set(id, {
        id,
        name: name || path.basename(filePath),
        path: filePath,
      });
    }
    return nodeMap.get(id)!;
  }

  // ---- component name -> file path mapping (per parent file) ----
  const importMapPerFile = new Map<string, Map<string, string>>(); // file -> { componentName -> resolvedPath }

  for (const file of files) {
    const content = await fs.readFile(file, 'utf-8');
    const { script, scriptSetup } = parseVueFile(content);
    const code = script + '\n' + scriptSetup;
    const { imports } = parseImports(code);
    const localMap = new Map<string, string>();
    for (const imp of imports) {
      const resolved = resolveImportPath(imp, file, root);
      if (resolved) {
        const base = path.basename(resolved, path.extname(resolved));
        localMap.set(base, resolved);
        // also match PascalCase from kebab-case import
        const pascal = toPascalCase(base);
        if (pascal !== base) localMap.set(pascal, resolved);
      }
    }
    importMapPerFile.set(file, localMap);
  }

  function resolveComponentName(parentFile: string, tag: string): string {
    const map = importMapPerFile.get(parentFile);
    if (map && map.has(tag)) return map.get(tag)!;
    return tag;
  }

  // ---- build component tree for provide/inject matching ----
  const parentOf = new Map<string, string[]>(); // childFile -> parentFiles[]
  for (const file of files) {
    const content = await fs.readFile(file, 'utf-8');
    const { template } = parseVueFile(content);
    if (!template.trim()) continue;
    const { parseTemplateComponents } = await import('../template-parser');
    const { components } = parseTemplateComponents(template);
    for (const comp of components) {
      const childPath = resolveComponentName(file, comp);
      if (!childPath || childPath === comp) continue;
      if (!parentOf.has(childPath)) parentOf.set(childPath, []);
      const arr = parentOf.get(childPath)!;
      if (!arr.includes(file)) arr.push(file);
    }
  }

  // ---- collect all raw edges per file ----
  const allProps: RawFlowEdge[] = [];
  const allChildEmits: RawFlowEdge[] = [];
  const allParentEmits: RawFlowEdge[] = [];
  const allVModels: RawFlowEdge[] = [];
  const allPiniaUsage: RawFlowEdge[] = [];
  const piniaStores: any[] = [];
  const vuexStores: any[] = [];
  const allVuexUsage: RawFlowEdge[] = [];
  const allProvides: RawFlowEdge[] = [];
  const allInjects: RawFlowEdge[] = [];
  const allRouter: RawFlowEdge[] = [];
  const allApi: RawFlowEdge[] = [];
  const allRefCalls: RawFlowEdge[] = [];
  const childExposesMap = new Map<string, string[]>();

  for (const file of files) {
    const props = await analyzeProps(file);
    allProps.push(...props);

    const emits = await analyzeEmits(file);
    allChildEmits.push(...emits.childEdges);
    allParentEmits.push(...emits.parentEdges);

    const vmodels = await analyzeVModel(file);
    allVModels.push(...vmodels);

    const pinia = await analyzePinia(file);
    piniaStores.push(...pinia.storeDefs);
    allPiniaUsage.push(...pinia.usageEdges);

    const vuex = await analyzeVuex(file);
    if (vuex.storeDef) vuexStores.push(vuex.storeDef);
    allVuexUsage.push(...vuex.usageEdges);

    const pi = await analyzeProvideInject(file);
    allProvides.push(...pi.provides);
    allInjects.push(...pi.injects);

    const router = await analyzeRouterDataFlow(file);
    allRouter.push(...router);

    const api = await analyzeApi(file);
    allApi.push(...api);

    const ref = await analyzeRef(file);
    allRefCalls.push(...ref.parentCalls);
    childExposesMap.set(file, ref.childExposes);
  }

  // ---- resolve prop edges ----
  for (const e of allProps) {
    const targetPath = resolveComponentName(e.source, e.target);
    if (!targetPath || targetPath === e.target) continue;
    ensureNode(e.source);
    ensureNode(targetPath);
    edges.push({
      source: getNodeId(e.source),
      target: getNodeId(targetPath),
      value: e.value,
      des: e.des,
      relation: e.relation,
    });
  }

  // ---- resolve v-model edges ----
  for (const e of allVModels) {
    const targetPath = resolveComponentName(e.source === e.target ? e.source : e.source, e.target);
    // v-model edges: source is parent file, target is tag; or source is tag, target is parent file
    let sourcePath = e.source;
    let targetPathResolved = e.target;
    if (e.source !== e.target) {
      if (!path.isAbsolute(e.source)) {
        // e.source is tag name, e.target is parent file
        sourcePath = resolveComponentName(e.target, e.source);
        targetPathResolved = e.target;
      } else {
        // e.source is parent file, e.target is tag name
        sourcePath = e.source;
        targetPathResolved = resolveComponentName(e.source, e.target);
      }
    }
    if (!sourcePath || !targetPathResolved) continue;
    if (!path.isAbsolute(sourcePath)) continue;
    if (!path.isAbsolute(targetPathResolved)) continue;
    ensureNode(sourcePath);
    ensureNode(targetPathResolved);
    edges.push({
      source: getNodeId(sourcePath),
      target: getNodeId(targetPathResolved),
      value: e.value,
      des: e.des,
      relation: e.relation,
    });
  }

  // ---- match emit edges ----
  for (const parent of allParentEmits) {
    const parentFile = parent.target;
    const eventName = parent.value;
    const tag = parent.source;
    const childFile = resolveComponentName(parentFile, tag);
    if (!childFile || childFile === tag) continue;

    // find matching child emit by event name
    const childMatch = allChildEmits.find(
      (c) => c.source === childFile && c.des === eventName
    );
    if (childMatch) {
      ensureNode(childFile);
      ensureNode(parentFile);
      edges.push({
        source: getNodeId(childFile),
        target: getNodeId(parentFile),
        value: childMatch.value,
        des: parent.des,
        relation: 'emit',
      });
    }
  }

  // ---- provide / inject matching ----
  for (const inj of allInjects) {
    const injectFile = inj.target;
    const key = inj.value;
    // walk up component tree to find provider
    const visited = new Set<string>();
    const queue = [injectFile];
    let foundProvider: string | null = null;
    while (queue.length && !foundProvider) {
      const curr = queue.shift()!;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const provides = allProvides.filter((p) => p.source === curr && p.des === key);
      if (provides.length) {
        foundProvider = curr;
        break;
      }
      const parents = parentOf.get(curr) || [];
      for (const p of parents) {
        if (!visited.has(p)) queue.push(p);
      }
    }
    if (foundProvider) {
      ensureNode(foundProvider);
      ensureNode(injectFile);
      edges.push({
        source: getNodeId(foundProvider),
        target: getNodeId(injectFile),
        value: key,
        des: key,
        relation: 'provide/inject',
      });
    }
  }

  // ---- pinia edges ----
  for (const store of piniaStores) {
    const storePath = store.path;
    ensureNode(storePath, `Pinia:${store.storeId}`);
  }
  for (const e of allPiniaUsage) {
    const store = piniaStores.find((s) => s.storeId === e.target || s.storeId === e.target);
    const storePath = store ? store.path : e.target;
    ensureNode(e.source);
    ensureNode(storePath, store ? `Pinia:${store.storeId}` : e.target);
    edges.push({
      source: getNodeId(e.source),
      target: getNodeId(storePath),
      value: e.value,
      des: e.des,
      relation: e.relation,
    });
  }

  // ---- vuex edges ----
  for (const store of vuexStores) {
    ensureNode(store.path, 'Vuex');
  }
  for (const e of allVuexUsage) {
    const store = vuexStores[0]; // use first store as default Vuex node
    const storePath = store ? store.path : 'Vuex';
    if (e.source === 'Vuex') {
      ensureNode(storePath, 'Vuex');
      ensureNode(e.target);
      edges.push({
        source: getNodeId(storePath),
        target: getNodeId(e.target),
        value: e.value,
        des: e.des,
        relation: e.relation,
      });
    } else if (e.target === 'Vuex') {
      ensureNode(e.source);
      ensureNode(storePath, 'Vuex');
      edges.push({
        source: getNodeId(e.source),
        target: getNodeId(storePath),
        value: e.value,
        des: e.des,
        relation: e.relation,
      });
    }
  }

  // ---- router edges ----
  const browserId = 'BROWSER';
  nodeMap.set(browserId, { id: browserId, name: 'BROWSER', path: 'BROWSER' });
  for (const e of allRouter) {
    if (e.target === 'BROWSER') {
      ensureNode(e.source);
      edges.push({
        source: getNodeId(e.source),
        target: browserId,
        value: e.value,
        des: e.des,
        relation: e.relation,
      });
    } else if (e.source === 'BROWSER') {
      ensureNode(e.target);
      edges.push({
        source: browserId,
        target: getNodeId(e.target),
        value: e.value,
        des: e.des,
        relation: e.relation,
      });
    }
  }

  // ---- ref edges ----
  for (const e of allRefCalls) {
    const childPath = resolveComponentName(e.source, e.target);
    if (!childPath || childPath === e.target) continue;
    const exposes = childExposesMap.get(childPath) || [];
    if (exposes.includes(e.des)) {
      ensureNode(e.source);
      ensureNode(childPath);
      edges.push({
        source: getNodeId(e.source),
        target: getNodeId(childPath),
        value: e.value,
        des: e.des,
        relation: 'ref',
      });
    }
  }

  // ---- api edges ----
  const apiId = 'API';
  nodeMap.set(apiId, { id: apiId, name: 'API', path: 'API' });
  for (const e of allApi) {
    const sourcePath = e.source === 'API' ? apiId : e.source;
    const targetPath = e.target === 'API' ? apiId : e.target;
    ensureNode(sourcePath);
    ensureNode(targetPath);
    edges.push({
      source: getNodeId(sourcePath),
      target: getNodeId(targetPath),
      value: e.value,
      des: e.des,
      relation: e.relation,
    });
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
  };
}

function toPascalCase(str: string): string {
  return str.replace(/(^|-)([a-z])/g, (_, __, letter) => letter.toUpperCase());
}
