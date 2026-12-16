export const $ = id => document.getElementById(id);

export function setOptions(select, items, placeholder) {
  select.replaceChildren();
  if (placeholder) select.add(new Option(placeholder,''));
  for (const [value,label] of items) select.add(new Option(label,value));
  select.disabled = items.length === 0;
}
