import { describe, expect, it } from 'vitest';
import {
  normaliseLineEndings,
  sanitiseHtmlBody,
  stripHtml,
} from '../../../server/src/email/sanitise.ts';

describe('sanitiseHtmlBody', () => {
  it('removes script tags and their contents', () => {
    const result = sanitiseHtmlBody('<p>Hello</p><script>alert(1)</script>');

    expect(result).not.toContain('<script');
    expect(result).not.toContain('alert(1)');
    expect(result).toContain('Hello');
  });

  it('removes event handler attributes', () => {
    const result = sanitiseHtmlBody('<img src="x" onerror="alert(1)">');

    expect(result).not.toContain('onerror');
  });

  it('removes javascript: urls', () => {
    const result = sanitiseHtmlBody('<a href="javascript:alert(1)">click</a>');

    expect(result).not.toContain('javascript:');
  });

  it('keeps safe formatting tags', () => {
    const result = sanitiseHtmlBody('<p>Hello <strong>world</strong></p>');

    expect(result).toContain('<strong>world</strong>');
  });

  it('keeps safe links', () => {
    const result = sanitiseHtmlBody('<a href="https://example.com">docs</a>');

    expect(result).toContain('href="https://example.com"');
  });

  it('removes iframes', () => {
    const result = sanitiseHtmlBody('<iframe src="https://evil.example"></iframe>');

    expect(result).not.toContain('<iframe');
  });

  it('removes style tags', () => {
    const result = sanitiseHtmlBody('<style>body{display:none}</style><p>Hi</p>');

    expect(result).not.toContain('<style');
  });
});

describe('stripHtml', () => {
  it('removes all tags', () => {
    expect(stripHtml('<p>Hello <b>world</b></p>')).toBe('Hello world');
  });

  it('decodes entities', () => {
    expect(stripHtml('<p>Tom &amp; Jerry</p>')).toBe('Tom & Jerry');
  });

  it('returns plain text unchanged', () => {
    expect(stripHtml('Just text')).toBe('Just text');
  });
});

describe('normaliseLineEndings', () => {
  it('converts CRLF to LF', () => {
    expect(normaliseLineEndings('a\r\nb')).toBe('a\nb');
  });

  it('converts lone CR to LF', () => {
    expect(normaliseLineEndings('a\rb')).toBe('a\nb');
  });
});
