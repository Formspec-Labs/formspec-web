import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
export function ResumeStrip({ lastHere, leftOffIn, onResume, resumeLabel = 'Resume', className = '', }) {
    return (_jsxs("div", { className: `fs-surface-primitive fs-resume-strip ${className}`, children: [_jsxs("p", { children: ["Last here ", lastHere, ". ", _jsxs("span", { children: ["You left off in ", leftOffIn, "."] })] }), _jsx("button", { type: "button", className: "fs-surface-action-button fs-surface-action-button--primary", onClick: onResume, children: resumeLabel })] }));
}
