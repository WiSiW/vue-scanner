import { parse as parseBabel } from '@babel/parser';
import traverse from '@babel/traverse';
import * as t from '@babel/types';
import { RawFlowEdge } from './types';
import { parseVueFile } from '../vue-parser';
import * as fs from 'fs-extra';

export async function analyzePinia(file: string): Promise<{ storeDefs: any[]; usageEdges: RawFlowEdge[] }> {
  const content = await fs.readFile(file, 'utf-8');
  const { script, scriptSetup } = parseVueFile(content);
  const code = script + '\n' + scriptSetup;
  const storeDefs: any[] = [];
  const usageEdges: RawFlowEdge[] = [];
  if (!code.trim()) return { storeDefs, usageEdges };

  const ast = parseBabel(code, {
    sourceType: 'module',
    plugins: ['typescript', 'jsx', 'decorators-legacy'],
  });

  const storeAliases: Map<string, string> = new Map(); // variable name -> store id

  traverse(ast, {
    CallExpression({ node }) {
      if (t.isIdentifier(node.callee, { name: 'defineStore' })) {
        const storeId = t.isStringLiteral(node.arguments[0]) ? node.arguments[0].value : '';
        const config = node.arguments[1];
        if (t.isObjectExpression(config)) {
          const stateKeys: string[] = [];
          const actionKeys: string[] = [];
          for (const prop of config.properties) {
            if (t.isObjectProperty(prop) || t.isObjectMethod(prop)) {
              const key = t.isIdentifier(prop.key) ? prop.key.name : t.isStringLiteral(prop.key) ? prop.key.value : '';
              if (key === 'state' && (t.isObjectProperty(prop) || t.isObjectMethod(prop))) {
                const stateObj = t.isObjectProperty(prop) ? prop.value : null;
                if (stateObj && t.isArrowFunctionExpression(stateObj)) {
                  const body = stateObj.body;
                  if (t.isObjectExpression(body)) {
                    for (const sprop of body.properties) {
                      if (t.isObjectProperty(sprop)) {
                        const skey = t.isIdentifier(sprop.key) ? sprop.key.name : t.isStringLiteral(sprop.key) ? sprop.key.value : '';
                        if (skey) stateKeys.push(skey);
                      }
                    }
                  }
                }
              }
              if (key === 'actions' && (t.isObjectProperty(prop) || t.isObjectMethod(prop))) {
                const actionsObj = t.isObjectProperty(prop) ? prop.value : null;
                if (actionsObj && t.isObjectExpression(actionsObj)) {
                  for (const aprop of actionsObj.properties) {
                    if (t.isObjectMethod(aprop) || t.isObjectProperty(aprop)) {
                      const akey = t.isIdentifier(aprop.key) ? aprop.key.name : t.isStringLiteral(aprop.key) ? aprop.key.value : '';
                      if (akey) actionKeys.push(akey);
                    }
                  }
                }
              }
            }
          }
          storeDefs.push({ path: file, storeId, stateKeys, actionKeys });
        }
      }

      // handle userStore.actionName()
      if (t.isMemberExpression(node.callee)) {
        const obj = node.callee.object;
        const prop = node.callee.property;
        if (t.isIdentifier(obj) && t.isIdentifier(prop)) {
          const alias = obj.name;
          const member = prop.name;
          if (storeAliases.has(alias)) {
            const storeId = storeAliases.get(alias)!;
            usageEdges.push({
              source: file,
              target: storeId,
              value: member,
              des: alias,
              relation: 'store-write',
            });
          }
        }
      }
    },
    VariableDeclarator({ node }) {
      if (t.isCallExpression(node.init) && t.isIdentifier(node.init.callee) && node.init.callee.name.startsWith('use') && node.init.callee.name.endsWith('Store')) {
        const alias = t.isIdentifier(node.id) ? node.id.name : '';
        const storeId = t.isStringLiteral(node.init.arguments[0]) ? node.init.arguments[0].value : '';
        if (alias) storeAliases.set(alias, storeId || alias);
      }
    },
    // track usage like userStore.userInfo
    MemberExpression({ node }) {
      const obj = node.object;
      const prop = node.property;
      if (t.isIdentifier(obj) && t.isIdentifier(prop)) {
        const alias = obj.name;
        const member = prop.name;
        if (storeAliases.has(alias)) {
          const storeId = storeAliases.get(alias)!;
          usageEdges.push({
            source: file,
            target: storeId,
            value: member,
            des: alias,
            relation: 'store-read',
          });
        }
      }
    },
  });

  return { storeDefs, usageEdges };
}
