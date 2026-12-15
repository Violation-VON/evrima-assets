// Extracted material parameters are linear RGB, not sRGB.
const fields={
  body:'Color4_CyanLayer',flank:'Color3_BlueLayer',underbelly:'Color2_GreenLayer',
  markings:'Color5_MagentaLayer',maleDisplay:'Color1_RedLayer',
  detail:'Color6_YellowLayer',eyes:'Color_Iris_Primary',
  teeth:'TeethColor',mouth:'MouthColor',claws:'ClawColor'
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
