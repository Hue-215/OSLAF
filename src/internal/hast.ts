// hast（HTML の構文木）の補助関数。数式・図の加工と検査で共有する
import type { Element, ElementContent } from 'hast';
import { find, type Schema } from 'property-information';

export const isElement = (node: ElementContent): node is Element => node.type === 'element';

export const hasClass = (element: Element, name: string): boolean => {
  const value = element.properties.className;
  return Array.isArray(value) && value.includes(name);
};

/** 構文木のプロパティの値を、属性の値の文字列にする（className などの配列は空白で区切る） */
export const stringValue = (value: unknown): string => (Array.isArray(value) ? value.join(' ') : String(value));

/** 構文木のプロパティ名（className、strokeWidth など）を、schema の属性名（class、stroke-width）に戻す */
export const attributeName = (schema: Schema, property: string): string => find(schema, property).attribute;
