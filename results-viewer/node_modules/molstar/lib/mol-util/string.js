/**
 * Copyright (c) 2018-2019 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author David Sehnal <david.sehnal@gmail.com>
 */
const reLine = /^/mg;
export function indentString(str, count, indent) {
    return count === 0 ? str : str.replace(reLine, indent.repeat(count));
}
/** Add space between camelCase text. */
export function splitCamelCase(str, separator = ' ') {
    return str.replace(/([a-z\xE0-\xFF])([A-Z\xC0\xDF])/g, `$1${separator}$2`);
}
/** Split camelCase text and capitalize. */
export function camelCaseToWords(str) {
    return capitalize(splitCamelCase(str));
}
export const lowerCase = (str) => str.toLowerCase();
export const upperCase = (str) => str.toUpperCase();
/** Return upper case if string, otherwise return empty string */
export function upperCaseAny(value) {
    if (!value)
        return '';
    return typeof value === 'string' ? value.toUpperCase() : `${value}`.toUpperCase();
}
/** Uppercase the first character of each word. */
export function capitalize(str) {
    return str.toLowerCase().replace(/^\w|\s\w/g, upperCase);
}
export function splitSnakeCase(str) {
    return str.replace(/_/g, ' ');
}
export function snakeCaseToWords(str) {
    return capitalize(splitSnakeCase(str));
}
export function splitKebabCase(str) {
    return str.replace(/-/g, ' ');
}
export function kebabCaseToWords(str) {
    return capitalize(splitKebabCase(str));
}
export function stringToWords(str) {
    return capitalize(splitCamelCase(splitSnakeCase(splitKebabCase(str))));
}
export function substringStartsWith(str, start, end, target) {
    const len = target.length;
    if (len > end - start)
        return false;
    for (let i = 0; i < len; i++) {
        if (str.charCodeAt(start + i) !== target.charCodeAt(i))
            return false;
    }
    return true;
}
export function interpolate(str, params) {
    return str.replace(/\$\{(\w+)\}/g, (_, key) => { var _a; return String((_a = params[key]) !== null && _a !== void 0 ? _a : ''); });
}
const idPathExpressionRe = /\$\{([^}]+)\}/g;
/** Replicate `substr(start, length)` using `substring`, clamping to available characters. */
function idSubstrLike(id, start, length) {
    if (length <= 0)
        return '';
    let from = start;
    if (from < 0)
        from = Math.max(0, id.length + from);
    return id.substring(from, from + length);
}
function evaluateIdPathExpression(expr, id) {
    const trimmed = expr.trim();
    const unsupported = () => new Error(`Unsupported id path expression: \${${expr}}`);
    if (!trimmed.startsWith('id'))
        throw unsupported();
    let remaining = trimmed.substring(2);
    let value = id;
    while (remaining.length > 0) {
        const call = /^\.(toLowerCase|toUpperCase|substr|substring|slice)\(([^()]*)\)/.exec(remaining);
        if (!call)
            throw unsupported();
        const method = call[1];
        const args = call[2].trim();
        if (method === 'toLowerCase' || method === 'toUpperCase') {
            if (args !== '')
                throw unsupported();
            value = method === 'toLowerCase' ? value.toLowerCase() : value.toUpperCase();
        }
        else {
            const indices = /^(\d+)(?:,\s*(\d+))?$/.exec(args);
            if (!indices || (method === 'substr' && indices[2] === undefined))
                throw unsupported();
            const start = +indices[1];
            const endOrLength = indices[2] !== undefined ? +indices[2] : undefined;
            switch (method) {
                case 'substr':
                    value = idSubstrLike(value, start, endOrLength);
                    break;
                case 'substring':
                    value = value.substring(start, endOrLength);
                    break;
                case 'slice':
                    value = value.slice(start, endOrLength);
                    break;
            }
        }
        remaining = remaining.substring(call[0].length);
    }
    return value;
}
/** Validate that a path template only uses supported `${id…}` expressions. */
export function validateIdPathTemplate(template) {
    for (const match of template.matchAll(idPathExpressionRe)) {
        evaluateIdPathExpression(match[1], 'test-id');
    }
}
export function interpolateIdPath(template, id) {
    return template.replace(idPathExpressionRe, (_, expr) => evaluateIdPathExpression(expr, id));
}
export function trimChar(str, char) {
    let start = 0;
    let end = str.length;
    while (start < end && str[start] === char)
        ++start;
    while (end > start && str[end - 1] === char)
        --end;
    return (start > 0 || end < str.length) ? str.substring(start, end) : str;
}
export function trimCharStart(str, char) {
    let start = 0;
    const end = str.length;
    while (start < end && str[start] === char)
        ++start;
    return (start > 0) ? str.substring(start, end) : str;
}
export function trimCharEnd(str, char) {
    let end = str.length;
    while (end > 0 && str[end - 1] === char)
        --end;
    return (end < str.length) ? str.substring(0, end) : str;
}
/** Simple function to strip tags from a string */
export function stripTags(str) {
    return str.replace(/<\/?[^>]+>/g, '');
}
/**
 * Escape string for use in Javascript regex
 *
 * From https://stackoverflow.com/questions/3446170/escape-string-for-use-in-javascript-regex/6969486#6969486
 */
export function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // $& means the whole matched string
}
