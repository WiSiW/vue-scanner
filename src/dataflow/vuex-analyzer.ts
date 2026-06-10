import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzeVuex(file: string): Promise<{ storeDef: any | null; usageEdges: RawFlowEdge[] }> {
  const content = await fs.readFile(file, 'utf-8');
  const { script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;
  let storeDef: any | null = null;
  const usageEdges: RawFlowEdge[] = [];
  if (!code.trim()) return { storeDef, usageEdges };

  const ast = parseBabel(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  traverse(ast, {
    // Vuex store definition
    NewExpression({ node }) {
      if (t.isMemberExpression(node.callee) && t.isIdentifier(node.callee.property, { name: 'Store' })) {
        const config = node.arguments[0];
        if (t.isObjectExpression(config)) {
          const states: string[] = [];
          const mutations: string[] = [];
          const actions: string[] = [];
          const getters: string[] = [];
          for (const prop of config.properties) {
            if (!t.isObjectProperty(prop) && !t.isObjectMethod(prop)) continue;
            const key = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : '';
            if (key === 'state' && t.isObjectProperty(prop) && t.isObjectExpression(prop.value)) {
              for (const sprop of prop.value.properties) {
                if (t.isObjectProperty(sprop)) {
                  const skey = t.isIdentifier(sprop.key) ? sprop.key.name : t.isStringLiteral(sprop.key) ? sprop.key.value : '';
                  if (skey) states.push(skey);
                }
              }
            }
            if (key === 'mutations' && (t.isObjectProperty(prop) || t.isObjectMethod(prop))) {
              const mobj = t.isObjectProperty(prop) ? prop.value : null;
              if (mobj && t.isObjectExpression(mobj)) {
                for (const m of mobj.properties) {
                  if (t.isObjectMethod(m) || t.isObjectProperty(m)) {
                    const mkey = t.isIdentifier(m.key) ? m.key.name : t.isStringLiteral(m.key) ? m.key.value : '';
                    if (mkey) mutations.push(mkey);
                  }
                }
              }
            }
            if (key === 'actions' && (t.isObjectProperty(prop) || t.isObjectMethod(prop))) {
              const aobj = t.isObjectProperty(prop) ? prop.value : null;
              if (aobj && t.isObjectExpression(aobj)) {
                for (const a of aobj.properties) {
                  if (t.isObjectMethod(a) || t.isObjectProperty(a)) {
                    const akey = t.isIdentifier(a.key) ? a.key.name : t.isStringLiteral(a.key) ? a.key.value : '';
                    if (akey) actions.push(akey);
                  }
                }
              }
            }
            if (key === 'getters' && (t.isObjectProperty(prop) || t.isObjectMethod(prop))) {
              const gobj = t.isObjectProperty(prop) ? prop.value : null;
              if (gobj && t.isObjectExpression(gobj)) {
                for (const g of gobj.properties) {
                  if (t.isObjectMethod(g) || t.isObjectProperty(g)) {
                    const gkey = t.isIdentifier(g.key) ? g.key.name : t.isStringLiteral(g.key) ? g.key.value : '';
                    if (gkey) getters.push(gkey);
                  }
                }
              }
            }
          }
          storeDef = { path: file, states, mutations, actions, getters };
        }
      }
    },
    // store.state.xxx / this.$store.state.xxx
    MemberExpression({ node }) {
      const chain = extractMemberChain(node);
      // patterns: store.state.xxx, this.$store.state.xxx, store.getters.xxx
      const idxState = chain.indexOf('state');
      const idxGetters = chain.indexOf('getters');
      const idxStore = chain.indexOf('store');
      if (idxStore >= 0 && idxState >= 0 && idxState < chain.length - 1) {
        const val = chain[idxState + 1];
        usageEdges.push({
          source: 'Vuex',
          target: file,
          value: val,
          des: 'state',
          relation: 'vuex-state',
        });
      }
      if (idxStore >= 0 && idxGetters >= 0 && idxGetters < chain.length - 1) {
        const val = chain[idxGetters + 1];
        usageEdges.push({
          source: 'Vuex',
          target: file,
          value: val,
          des: 'getter',
          relation: 'vuex-state',
        });
      }
    },
    // commit('XXX') / store.commit('XXX')
    CallExpression({ node }) {
      const callee = node.callee;
      let methodName = '';
      if (t.isIdentifier(callee, { name: 'commit' })) {
        methodName = 'commit';
      } else if (t.isMemberExpression(callee) && t.isIdentifier(callee.property, { name: 'commit' })) {
        methodName = 'commit';
      } else if (t.isIdentifier(callee, { name: 'dispatch' })) {
        methodName = 'dispatch';
      } else if (t.isMemberExpression(callee) && t.isIdentifier(callee.property, { name: 'dispatch' })) {
        methodName = 'dispatch';
      }
      if (methodName && node.arguments.length > 0) {
        const arg = node.arguments[0];
        const des = t.isStringLiteral(arg) ? arg.value : '';
        if (des) {
          usageEdges.push({
            source: file,
            target: 'Vuex',
            value: '',
            des,
            relation: `vuex-${methodName}`,
          });
        }
      }
    },
  });

  return { storeDef, usageEdges };
}

function extractMemberChain(node: t.MemberExpression): string[] {
  const chain: string[] = [];
  let current: t.Node = node;
  while (t.isMemberExpression(current)) {
    const prop = t.isIdentifier(current.property) ? current.property.name : '';
    if (prop) chain.unshift(prop);
    current = current.object;
  }
  if (t.isIdentifier(current)) chain.unshift(current.name);
  if (t.isThisExpression(current)) chain.unshift('this');
  return chain;
}
