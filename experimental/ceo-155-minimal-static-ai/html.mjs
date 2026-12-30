import { assert, escape as e } from './common.mjs';
const alphabet='0123456789bcdefghjkmnpqrstuvwxyz';
export const compare=(a,b)=>a<b?-1:a>b?1:0;
export function bounds(prefix) {
  const lon=[-180,180],lat=[-90,90];let even=true;
  for(const c of prefix) { const n=alphabet.indexOf(c); assert.ok(n>=0); for(let b=4;b>=0;b--) {const a=even?lon:lat; a[(n>>b)&1?0:1]=(a[0]+a[1])/2;even=!even;} }
  return {west:lon[0],south:lat[0],east:lon[1],north:lat[1]};
}
const style=':root{color-scheme:dark}body{overflow-wrap:anywhere;max-width:60rem;margin:2rem auto;padding:0 1rem;background:#0b1220;color:#e8edf5;font:16px/1.5 system-ui}a{color:#a5caff}pre,code{white-space:pre-wrap;overflow-wrap:anywhere}blockquote{border-left:3px solid #536079;padding-left:1rem;margin:1rem 0}article{border-top:1px solid #536079;padding:1rem 0}';
export const document=(title,body)=>`<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Read signed spatial atoms with ordinary HTTP."><title>${e(title)}</title><style>${style}</style></head><body><main>${body}</main></body></html>\n`;
export const link=(href,label)=>`<a href="${e(href)}">${e(label)}</a>`;
export const visibleLink = (href, label) => `${link(href, label)} <code>${e(href)}</code>`;
export function htmlText(value) {
  // HTML and UTF-8 cannot represent a literal NUL or lone surrogate.
  const escaped = /[\u0000\uD800-\uDFFF]/u.test(value);
  const readable = escaped ? value.replace(/[\\\u0000\uD800-\uDFFF]/gu, char => JSON.stringify(char).slice(1, -1)) : value;
  return { text: e(readable).replaceAll('\r', '&#13;'), note: escaped ? ' · NUL and lone surrogates use \\u escapes. Backslashes are doubled.' : '' };
}
