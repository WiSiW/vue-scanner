import { parse as parseTemplate, NodeTypes, ElementNode } from '@vue/compiler-dom';
import { TemplateParseResult } from './types';

export function parseTemplateComponents(template: string): TemplateParseResult {
  const components: string[] = [];
  if (!template.trim()) return { components };

  const ast = parseTemplate(template, { comments: true });

  function walk(node: any) {
    if (node.type === NodeTypes.ELEMENT) {
      const el = node as ElementNode;
      const tag = el.tag;
      if (tag && tag[0] && tag[0] === tag[0].toUpperCase()) {
        if (!components.includes(tag)) components.push(tag);
      }
      if (el.children) {
        el.children.forEach(walk);
      }
    }
  }

  if (ast.children) {
    ast.children.forEach(walk);
  }

  return { components };
}
