import type { HeadingNode } from '@/renderer/lib/markdown';
import { nestHeadingNodes } from '@/renderer/lib/heading-tree';

function slugifyTextHeading(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return slug || 'chapter';
}

function createTextHeadingSlugger(): (value: string) => string {
  const seen = new Map<string, number>();

  return (value: string) => {
    const base = slugifyTextHeading(value);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

const chineseChapterNumber = '[零〇一二两三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟萬]+';
const arabicChapterNumber = '[0-9０-９]+';
const chapterNumber = `(?:${arabicChapterNumber}|${chineseChapterNumber})`;
const explicitChapterPattern = new RegExp(`^第\\s*${chapterNumber}\\s*(?:章节|章|节|回|卷|部|篇|集)`, 'u');
const numberedChapterPattern = new RegExp(`^${chapterNumber}\\s*(?:[、.．,，:：)）-]|\\s+)`, 'u');
const bareChapterNumberPattern = new RegExp(`^${chapterNumber}$`, 'u');
const markdownTextHeadingPattern = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/u;
const surroundingQuotePattern = /^[\s'"‘’“”「」『』《》【】([{（]+|[\s'"‘’“”「」『』《》【】)\]}）]+$/gu;

function normalizeTextChapterLine(line: string): string {
  return line.replace(surroundingQuotePattern, '').trim();
}

function isTextChapterLine(line: string): boolean {
  const title = normalizeTextChapterLine(line);
  if (!title || title.length > 80) {
    return false;
  }

  return explicitChapterPattern.test(title)
    || numberedChapterPattern.test(title)
    || bareChapterNumberPattern.test(title);
}

export function buildTextHeadingTree(source: string): HeadingNode[] {
  const slug = createTextHeadingSlugger();
  const headings = source
    .split('\n')
    .flatMap((line, index) => {
      const markdownHeading = normalizeTextChapterLine(line).match(markdownTextHeadingPattern);
      if (markdownHeading) {
        const title = markdownHeading[2].trim();
        return title
          ? [{
            id: slug(title),
            level: markdownHeading[1].length,
            sourceLine: index + 1,
            title,
            collapsed: false,
            children: [],
          }]
          : [];
      }

      const title = normalizeTextChapterLine(line);
      if (!isTextChapterLine(title)) {
        return [];
      }
      return [{
        id: slug(title),
        level: 1,
        sourceLine: index + 1,
        title,
        collapsed: false,
        children: [],
      }];
    });

  return nestHeadingNodes(headings);
}

