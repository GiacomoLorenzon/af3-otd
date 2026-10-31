"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rowStyle = exports.smallBtnStyle = exports.btnStyle = exports.numInputStyle = exports.hintStyle = exports.labelStyle = void 0;
exports.SectionDivider = SectionDivider;
const jsx_runtime_1 = require("react/jsx-runtime");
function SectionDivider({ label }) {
    return ((0, jsx_runtime_1.jsxs)("div", { style: { display: 'flex', alignItems: 'center', gap: '8px', margin: '14px 0 6px' }, children: [(0, jsx_runtime_1.jsx)("span", { style: { color: '#999', fontSize: '12px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }, children: label }), (0, jsx_runtime_1.jsx)("div", { style: { flex: 1, height: '1px', background: '#333' } })] }));
}
exports.labelStyle = { display: 'block', color: '#888', marginTop: '4px', marginBottom: '2px', fontSize: '11px' };
exports.hintStyle = { color: '#666', fontSize: '11px', margin: '4px 0 0', fontStyle: 'italic' };
exports.numInputStyle = { width: '60px', background: '#252525', border: '1px solid #444', color: '#ddd', borderRadius: '2px', padding: '1px 4px', fontSize: '12px' };
exports.btnStyle = { border: 'none', color: '#ddd', padding: '6px 8px', cursor: 'pointer', borderRadius: '3px', fontSize: '12px' };
exports.smallBtnStyle = { ...exports.btnStyle, padding: '2px 7px', fontSize: '11px' };
exports.rowStyle = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#1e1e1e', padding: '3px 6px', marginBottom: '2px', borderRadius: '2px' };
