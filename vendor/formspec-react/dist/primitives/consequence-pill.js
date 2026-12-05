import { jsx as _jsx } from "react/jsx-runtime";
export function ConsequencePill({ label, active = false, conditional = false, title, className }) {
    const classes = ['formspec-consequence-pill'];
    if (active)
        classes.push('formspec-consequence-pill--active');
    if (conditional)
        classes.push('formspec-consequence-pill--conditional');
    if (className)
        classes.push(className);
    return _jsx("span", { className: classes.join(' '), title: title, children: label });
}
