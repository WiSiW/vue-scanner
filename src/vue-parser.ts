import { parse as parseSFC } from '@vue/compiler-sfc';
import { VueParseResult } from './types';

export function parseVueFile(content: string): VueParseResult {
  const { descriptor } = parseSFC(content, { sourceMap: false });

  const template = descriptor.template?.content ?? '';
  const script = descriptor.script?.content ?? '';
  const scriptSetup = descriptor.scriptSetup?.content ?? '';
  const styles = descriptor.styles.map((s) => s.content);

  return { template, script, scriptSetup, styles };
}
