// 生成したSVGの加工（docs/content-schema.md#変換）。
// 同じページの複数の図でIDが重複しないよう接頭辞を付け、黒と白を両テーマの前景色・背景色に合わせる

const BLACK = /^(#000|#000000|black)$/i;
const WHITE = /^(#fff|#ffffff|white)$/i;
const COLOR_ATTRIBUTES = ['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color'];

/** style 属性の中の宣言の色を置き換える */
function replaceStyleColors(style: string): string {
  return style.replace(/([a-z-]+)\s*:\s*([^;]+)/gi, (whole, property: string, value: string) => {
    const trimmed = value.trim();
    if (!COLOR_ATTRIBUTES.includes(property.toLowerCase())) return whole;
    if (BLACK.test(trimmed)) return `${property}:currentColor`;
    if (WHITE.test(trimmed)) return `${property}:var(--bg)`;
    return whole;
  });
}

/** 1つの開始タグの属性を加工する */
function transformTag(tag: string, prefix: string): string {
  // 色の属性。白は属性の値に var() を使えないため、style に移す
  const moved: string[] = [];
  let result = tag.replace(
    new RegExp(`\\s(${COLOR_ATTRIBUTES.join('|')})=(['"])([^'"]*)\\2`, 'gi'),
    (whole, name: string, quote: string, value: string) => {
      if (BLACK.test(value.trim())) return ` ${name}=${quote}currentColor${quote}`;
      if (WHITE.test(value.trim())) {
        moved.push(`${name}:var(--bg)`);
        return '';
      }
      return whole;
    },
  );
  result = result.replace(/\sstyle=(['"])([^'"]*)\1/i, (_whole, quote: string, value: string) => {
    const style = [replaceStyleColors(value), ...moved].filter(Boolean).join(';');
    moved.length = 0;
    return ` style=${quote}${style}${quote}`;
  });
  if (moved.length > 0) result = result.replace(/\s*(\/?)>$/, ` style="${moved.join(';')}"$1>`);

  // ID と参照
  result = result
    .replace(/\sid=(['"])([^'"]+)\1/g, (_w, q: string, id: string) => ` id=${q}${prefix}-${id}${q}`)
    .replace(/((?:xlink:)?href)=(['"])#([^'"]+)\2/g, (_w, name: string, q: string, id: string) => `${name}=${q}#${prefix}-${id}${q}`)
    .replace(/url\(#([^)]+)\)/g, (_w, id: string) => `url(#${prefix}-${id})`);
  return result;
}

/** XML宣言・DOCTYPE・コメントを除き、<svg から始まる文字列にする */
export const stripProlog = (svg: string): string =>
  svg
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();

export function transformSvg(svg: string, prefix: string): string {
  const body = stripProlog(svg);
  let transformed = body.replace(/<[a-zA-Z][^<>]*>/g, (tag) => transformTag(tag, prefix));
  // ルートの fill を currentColor にする（色を指定しない文字の字形が前景色になる）
  transformed = transformed.replace(/^<svg\b([^>]*)>/, (_whole, attributes: string) => {
    const withoutFill = attributes.replace(/\sfill=(['"])[^'"]*\1/, '');
    return `<svg${withoutFill} fill="currentColor">`;
  });
  return transformed;
}
