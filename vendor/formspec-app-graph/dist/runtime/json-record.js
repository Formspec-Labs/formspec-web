/** @filedesc Shared pure JSON record helpers for runtime and authoring graph modules. */
export function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value
        : undefined;
}
export function ownProp(value, key) {
    return value && Object.prototype.hasOwnProperty.call(value, key)
        ? value[key]
        : undefined;
}
export function stringProp(value, key) {
    const candidate = ownProp(value, key);
    return typeof candidate === 'string' ? candidate : undefined;
}
export function recordArray(value) {
    if (!Array.isArray(value))
        return [];
    const items = [];
    for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index))
            continue;
        const item = record(value[index]);
        if (item)
            items.push(item);
    }
    return items;
}
