import { errorMessage } from '../core/errors.ts';
import { parseRef, type LawRef } from '../core/ref.ts';

export interface Annotation {
  file: string;
  line: number;
  ref: LawRef;
}

export interface AnnotationResult {
  annotations: Annotation[];
  /** Malformed marks as `file:line: message`. A typo must not silently disable a check. */
  problems: string[];
}

const MARK = /(?<![\w@.])@law(?=\s|$)[ \t]*(\S*)/g;

/** Finds `@law <ref>` marks line by line. It does not parse the language, so marks in strings count too. */
export function findAnnotations(file: string, source: string): AnnotationResult {
  const annotations: Annotation[] = [];
  const problems: string[] = [];
  source.split(/\r\n|\r|\n/).forEach((text, index) => {
    const line = index + 1;
    for (const match of text.matchAll(MARK)) {
      const token = (match[1] ?? '').replace(/(?:\*\/|-->)$/, '');
      try {
        annotations.push({ file, line, ref: parseRef(token) });
      } catch (error) {
        problems.push(`${file}:${line}: ${errorMessage(error)}`);
      }
    }
  });
  return { annotations, problems };
}
