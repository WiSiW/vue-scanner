import { parse as parseTemplate, NodeTypes, ElementNode, DirectiveNode } from '@vue/compiler-dom';
import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeRef(file: string): Promise<{ parentCalls: RawFlowEdge[]; childExposes: string[] }> {
  const content = await fs.readFile(file, 'utf-8');
  const { template, script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;

  const parentCalls: RawFlowEdge[] = [];
  const childExposes: string[] = [];

  // 1. scan template for ref="xxx" on component tags
  const refMap = new Map<string, string>(); // refName -> tagName

  if (template.trim()) {
    const ast = parseTemplate(template, { comments: true });
    function walk(node: any) {
      if (node.type === NodeTypes.ELEMENT) {
        const el = node as ElementNode;
        const tag = el.tag;
        if (tag && tag[0] && tag[0] === tag[0].toUpperCase()) {
          for (const prop of el.props) {
            if (prop.type === NodeTypes.DIRECTIVE && (prop as DirectiveNode).name === 'ref') {
              const dir = prop as DirectiveNode;
              const refName = dir.exp && dir.exp.type === NodeTypes.SIMPLE_EXPRESSION ? dir.exp.content : '';
              if (refName) refMap.set(refName, tag);
            }
            if (prop.type === NodeTypes.ATTRIBUTE && prop.name === 'ref') {
              const refName = prop.value ? prop.value.content : '';
              if (refName) refMap.set(refName, tag);
            }
          }
        }
        if (el.children) el.children.forEach(walk);
      }
    }
    if (ast.children) ast.children.forEach(walk);
  }

  // 2. scan script for ref method calls
  if (code.trim()) {
    const ast = parseBabel(code, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx', 'decorators-legacy'],
    });

    traverse(ast, {
      CallExpression({ node }) {
        const chain = extractCallChain(node.callee);
        if (chain.length < 2) return;

        let refName = '';
        let methodName = chain[chain.length - 1];

        const refsIdx = chain.indexOf('$refs');
        if (refsIdx >= 0 && chain.length > refsIdx + 1) {
          refName = chain[refsIdx + 1];
        } else if (chain.length === 2) {
          if (chain[1] === 'value' && chain.length >= 3) {
            refName = chain[0];
            methodName = chain[2];
          } else {
            refName = chain[0];
            methodName = chain[1];
          }
        } else if (chain.length === 3 && chain[1] === 'value') {
          refName = chain[0];
          methodName = chain[2];
        } else {
          refName = chain[0];
          methodName = chain[chain.length - 1];
        }

        if (refName && methodName && refMap.has(refName)) {
          parentCalls.push({
            source: file,
            target: refMap.get(refName)!,
            value: '',
            des: methodName,
            relation: 'ref',
          });
        }
      },
    });
  }

  // 3. scan child component for defineExpose / methods
  if (code.trim()) {
    const ast = parseBabel(code, {
      sourceType: 'module',
      plugins: ['typescript', 'jsx', 'decorators-legacy'],
    });

    traverse(ast, {
      CallExpression({ node }) {
        if (t.isIdentifier(node.callee, { name: 'defineExpose' })) {
          const arg = node.arguments[0];
          if (t.isObjectExpression(arg)) {
            for (const prop of arg.properties) {
              if (t.isObjectProperty(prop) || t.isObjectMethod(prop)) {
                const key = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : '';
                if (key) childExposes.push(key);
              }
            }
          }
        }
      },
      ObjectProperty({ node }) {
        if (t.isIdentifier(node.key, { name: 'methods' }) || t.isStringLiteral(node.key, { value: 'methods' })) {
          if (t.isObjectExpression(node.value)) {
            for (const prop of node.value.properties) {
              if (t.isObjectProperty(prop) || t.isObjectMethod(prop)) {
                const key = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : '';
                if (key) childExposes.push(key);
              }
            }
          }
        }
      },
    });
  }

  return { parentCalls, childExposes };
}

function extractCallChain(node: t.Node): string[] {
  const chain: string[] = [];
  let current: t.Node = node;
  while (t.isMemberExpression(current)) {
    const prop = t.isIdentifier(current.property) ? current.property.name : t.isStringLiteral(current.property) ? current.property.value : '';
    if (prop) chain.unshift(prop);
    current = current.object;
  }
  if (t.isIdentifier(current)) chain.unshift(current.name);
  if (t.isThisExpression(current)) chain.unshift('this');
  return chain;
}
