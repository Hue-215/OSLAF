// リリースの版の更新で書き換えるファイルの間の一致（docs/release.md#確認項目）。
// 食い違いを検出する。版の上げ忘れは検出しない
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../helpers/project.ts';

function readText(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

function readJson<T>(file: string): T {
  return JSON.parse(readText(file)) as T;
}

const version = readJson<{ version: string }>('package.json').version;

/** version から決まる、科目の peerDependencies の oslaf の範囲（1.0.0の前は ^0.<マイナー>.0、以降は ^<メジャー>.0.0） */
function expectedPeerRange(value: string): string {
  const [major, minor] = value.split('.');
  return major === '0' ? `^0.${minor}.0` : `^${major}.0.0`;
}

/** 例を書いた文書（フレームワークのタグと、科目の peerDependencies を含む） */
const exampleDocs = ['README.md', 'docs/distribution.md'];

describe('版の更新', () => {
  it('package-lock.json の version が package.json と一致する', () => {
    const lock = readJson<{ version: string; packages: Record<string, { version?: string }> }>('package-lock.json');
    expect(lock.version).toBe(version);
    expect(lock.packages['']?.version).toBe(version);
  });

  it.each(exampleDocs)('%s のフレームワークのタグの参照が、すべて v<version> である', (file) => {
    // 所有者とリポジトリの表記の揺れも拾うため、大文字と小文字を区別せずに探し、表記を含めて照合する
    const refs = readText(file).match(/github:Hue-215\/OSLAF#[^\s"'`)]*/gi) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ref).toBe(`github:Hue-215/OSLAF#v${version}`);
  });

  it.each(exampleDocs)('%s の科目の peerDependencies の oslaf が、version から決まる範囲である', (file) => {
    const ranges = [...readText(file).matchAll(/"peerDependencies":\s*\{\s*"oslaf":\s*"([^"]*)"/g)].map((match) => match[1]);
    expect(ranges.length).toBeGreaterThan(0);
    for (const range of ranges) expect(range).toBe(expectedPeerRange(version));
  });

  it('examples/subject/package.json の peerDependencies の oslaf が、version から決まる範囲である', () => {
    const subject = readJson<{ peerDependencies?: Record<string, string> }>('examples/subject/package.json');
    expect(subject.peerDependencies?.oslaf).toBe(expectedPeerRange(version));
  });
});
