// Extracted material parameters are linear RGB, not sRGB.
const fields={
  body:'color4CyanLayer',flank:'color3BlueLayer',underbelly:'color2GreenLayer',
  markings:'color5MagentaLayer',maleDisplay:'color1RedLayer',
  detail:'color6YellowLayer',eyes:'colorIrisPrimary',
  teeth:'teethColor',mouth:'mouthColor',claws:'clawColor'
};
export const colourNames=Object.keys(fields);
export function materialPalette(entry){
  const defaults={};
  for(const [key,field] of Object.entries(fields)){
    const c=key==='eyes'?entry.eyeColors?.[field]:entry.skinColors?.[field];
    if(c&&[c.R,c.G,c.B].every(Number.isFinite))defaults[key]=[c.R,c.G,c.B];
  }
  return defaults;
}
// White is a neutral render value when native parameters are unavailable.
export function initialPalette(defaults){
  return Object.fromEntries(colourNames.map(key=>[key,[...(defaults[key]??[1,1,1])]]));
}
// Selected input values are independent of material defaults and visibility.
export function inputPalette(defaults,selections){
  const palette=initialPalette(defaults);
  for(const key of colourNames)if(selections[key])palette[key]=[...selections[key]];
  return palette;
}
export function effectivePalette(defaults,selections,regions){
  const palette=initialPalette(defaults);
  for(const key of colourNames)if(regions.has(key)&&selections[key])palette[key]=[...selections[key]];
  return palette;
}
export function mergeSelections(selections,colours,regions){
  for(const key of colourNames){
    const value=colours[key];
    if(regions.has(key)&&Array.isArray(value)&&value.length===3&&value.every(Number.isFinite))selections[key]=[...value];
  }
}
