import { Extension, Mark, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

export const sizes = [14, 16, 18, 20, 24, 28, 32];
const Size = Mark.create({
  name: 'size',
  addAttributes() { return { px: { default: 18 } }; },
  parseHTML() { return [{ tag: 'span[data-size]', getAttrs: el => {
    const px = Number((el as HTMLElement).dataset.size);
    return sizes.includes(px) ? {px} : false;
  } }]; },
  renderHTML({mark}) { return ['span', {'data-size': mark.attrs.px, style: 'font-size:' + mark.attrs.px + 'px'}, 0]; },
});

export function headingLevel(text: string) {
  const line = text.trim();
  if (line.length > 65) return 0;
  if (/^第[〇零一二三四五六七八九十百千万两\d０-９]+卷(?:\s|[　：:·—-]|$)/u.test(line)) return 1;
  if (/^(?:序章|楔子|尾声|终章|后记|第[〇零一二三四五六七八九十百千万两\d０-９]+[章节回])(?:\s|[　：:·—-]|$)/u.test(line)) return 2;
  return 0;
}

const NovelKeys = Extension.create({
  name: 'novelKeys', priority: 1100,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const {view,state,commands} = this.editor;
        const {$from,empty} = state.selection;
        if (view.composing || !empty || $from.parentOffset !== $from.parent.content.size) return false;
        const level = headingLevel($from.parent.textContent);
        if ($from.parent.type.name === 'paragraph' && level) {
          return this.editor.chain().setHeading({level: level as 1|2}).splitBlock().setParagraph().run();
        }
        if ($from.parent.type.name === 'heading') return commands.splitBlock() && commands.setParagraph();
        return false;
      },
    };
  },
});

export function extensions() {
  return [StarterKit.configure({blockquote:false, bulletList:false, code:false, codeBlock:false,
    dropcursor:false, horizontalRule:false, italic:false, link:false, listItem:false, listKeymap:false,
    orderedList:false, strike:false, underline:false, trailingNode:false, heading:{levels:[1,2,3]}}), Size, NovelKeys];
}
function escapeText(s: string) { return s.replace(/[\\*#<>]/g, '\\$&'); }

export function serialize(doc: JSONContent) {
  return (doc.content ?? []).map(block => {
    const prefix = block.type === 'heading' ? '#'.repeat(block.attrs?.level || 2) + ' ' : '';
    const content = (block.content ?? []).map(run => {
      if (run.type === 'hardBreak') return '<br>';
      let value = escapeText(run.text ?? '');
      if (run.marks?.some(m => m.type === 'bold')) value = '**' + value + '**';
      const px = run.marks?.find(m => m.type === 'size')?.attrs?.px;
      if (sizes.includes(px)) value = '<span style="font-size:' + px + 'px">' + value + '</span>';
      return value;
    }).join('');
    return prefix + content;
  }).join('\n');
}

function inline(s: string): JSONContent[] {
  const runs: JSONContent[] = [];
  let buf = '', bold = false, px = 0;
  const flush = () => {
    if (!buf) return;
    const marks: NonNullable<JSONContent['marks']> = [];
    if (bold) marks.push({type:'bold'});
    if (px) marks.push({type:'size',attrs:{px}});
    runs.push({type:'text',text:buf,marks}); buf = '';
  };
  const tokens = /\\[\\*#<>]|\*\*|<br>|<span style="font-size:(14|16|18|20|24|28|32)px">|<\/span>/g;
  let from = 0;
  for (const match of s.matchAll(tokens)) {
    buf += s.slice(from,match.index); from = match.index + match[0].length;
    if (match[0][0] === '\\') { buf += match[0][1]; continue; }
    if (match[0] === '**' && !bold && !s.slice(from).includes('**')) { buf += '**'; continue; }
    flush();
    if (match[0] === '**') bold = !bold;
    else if (match[0] === '<br>') runs.push({type:'hardBreak'});
    else px = Number(match[1]) || 0;
  }
  buf += s.slice(from); flush(); return runs;
}

export function parse(source: string): JSONContent {
  return {type:'doc', content:source.replace(/^\uFEFF/, '').split(/\r\n?|\n/).map(line => {
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    return {type:heading?'heading':'paragraph', ...(heading?{attrs:{level:heading[1].length}}:{}),content:inline(heading?heading[2]:line)};
  })};
}
export const blockText = (b:JSONContent) => (b.content ?? []).map(x=>x.type==='hardBreak'?'\n':x.text??'').join('');
export const plain = (doc:JSONContent) => (doc.content ?? []).map(blockText).join('\n');
export const importPlain = (text:string, recognize:boolean) => text.split(/\r\n?|\n/).map(line => {
  const level = recognize ? headingLevel(line) : 0;
  return (level ? '#'.repeat(level)+' ' : '') + escapeText(line);
}).join('\n');
