import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { FIELD_RULER_STATE_LABELS, FIELD_RULER_TICK_STATES, summarizeFieldRuler, } from '@formspec-org/layout';
const TICK_WIDTH = 4;
const TICK_GAP = 2;
const HEIGHT = 14;
const PITCH = TICK_WIDTH + TICK_GAP;
/** The warning diamond is 6px wide on a 4px cell; this margin keeps an end-of-row diamond inside the box. */
const BLEED = 1;
/**
 * Each state's shape, drawn in a 4×14 cell at `x`. Shape, not colour, carries the state (design-system §4.3):
 * solid bar, three dashes, hollow bar, baseline stub, diamond, bar with a gap, mid-height dash.
 */
function TickShape({ state, x }) {
    const className = `formspec-ruler__tick formspec-ruler__tick--${state}`;
    switch (state) {
        case 'answered':
            return _jsx("rect", { className: className, "data-state": state, x: x, y: 0, width: TICK_WIDTH, height: HEIGHT });
        case 'carried':
            return (_jsxs("g", { className: className, "data-state": state, children: [_jsx("rect", { x: x, y: 0, width: TICK_WIDTH, height: 3 }), _jsx("rect", { x: x, y: 5.5, width: TICK_WIDTH, height: 3 }), _jsx("rect", { x: x, y: 11, width: TICK_WIDTH, height: 3 })] }));
        case 'open':
            return _jsx("rect", { className: className, "data-state": state, x: x + 0.5, y: 0.5, width: TICK_WIDTH - 1, height: HEIGHT - 1 });
        case 'optional':
            return _jsx("rect", { className: className, "data-state": state, x: x, y: HEIGHT - 3, width: TICK_WIDTH, height: 3 });
        case 'warning': {
            const cx = x + TICK_WIDTH / 2;
            return _jsx("polygon", { className: className, "data-state": state, points: `${cx},3 ${cx + 3},7 ${cx},11 ${cx - 3},7` });
        }
        case 'error':
            return (_jsxs("g", { className: className, "data-state": state, children: [_jsx("rect", { x: x, y: 0, width: TICK_WIDTH, height: 8.5 }), _jsx("rect", { x: x, y: 11, width: TICK_WIDTH, height: 3 })] }));
        case 'skipped':
            return _jsx("rect", { className: className, "data-state": state, x: x, y: 6.25, width: TICK_WIDTH, height: 1.5 });
    }
}
function RulerSvg({ states, label, className }) {
    const width = Math.max(TICK_WIDTH, states.length * PITCH - TICK_GAP) + 2 * BLEED;
    const a11y = label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label };
    return (_jsx("svg", { className: className ? `formspec-ruler ${className}` : 'formspec-ruler', viewBox: `${-BLEED} 0 ${width} ${HEIGHT}`, width: width, height: HEIGHT, focusable: "false", ...a11y, children: states.map((state, i) => _jsx(TickShape, { state: state, x: i * PITCH }, i)) }));
}
/** A row of ticks, one per line. `role="img"` with the full text equivalent from `summarizeFieldRuler`. */
export function FieldRuler({ ticks, ariaLabel, className }) {
    const label = ariaLabel ?? summarizeFieldRuler(ticks).label;
    return _jsx(RulerSvg, { states: ticks.map(t => t.state), label: label, className: className });
}
/** A list pairing each tick shape with its words. The shapes are decorative here; the words are the content. */
export function FieldRulerLegend({ states = FIELD_RULER_TICK_STATES, labels, className }) {
    return (_jsx("ul", { className: className ? `formspec-ruler-legend ${className}` : 'formspec-ruler-legend', children: states.map(state => (_jsxs("li", { className: "formspec-ruler-legend__item", "data-state": state, children: [_jsx(RulerSvg, { states: [state] }), _jsx("span", { children: labels?.[state] ?? FIELD_RULER_STATE_LABELS[state] })] }, state))) }));
}
