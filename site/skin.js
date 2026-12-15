import * as THREE from 'three';

// Example player colours are linear RGB, not sRGB hex values.
export const sample = {
  body:[0.68668532371521,0.44520118832588,0.27889427542686],
  flank:[0.3662526011467,0.27049779891968,0.18447498977184],
  underbelly:[0.76052451133728,0.59061884880066,0.47353148460388],
  markings:[0.10224173218012,0.078187420964241,0.068478167057037],
  maleDisplay:[0.39675521850586,0.130136474967,0.093058958649635],
  detail:[0,0,0], eyes:[0,0,0],
  teeth:[0.34999999403954,0.25226068496704,0.17499999701977],
  mouth:[0.40000000596046,0.22304730117321,0.17946799099445],
  claws:[0.10000000149012,0.089582003653049,0.065104000270367]
};
const local = entry => entry.textures.filter(t=>!t.name.startsWith('Shared / '));
const stem = t => t.name.replace(/\.png$/i,'');
const patternNumber = t => Number(stem(t).match(/pattern_?(\d+)/i)?.[1] ?? 0);
export function patterns(entry) {
  return local(entry).filter(t=>/pattern/i.test(t.name) && !/palette|mask|hatch|hatcl|juv/i.test(t.name))
    .sort((a,b)=>patternNumber(a)-patternNumber(b)||a.name.localeCompare(b.name));
}
export function choosePattern(entry,stage,index) {
  const all=local(entry);
  const young=stage==='hatchling'?/hatch|hatcl/i:stage==='juvenile'?/juv/i:null;
  if(young){const t=all.find(t=>young.test(t.name)&&/pattern/i.test(t.name));if(t)return t;}
  const list=patterns(entry);
  return list[index]??list.find(t=>patternNumber(t)===3)??list[0];
}
function choose(entry,regex) {return local(entry).find(t=>regex.test(stem(t)));}
function loadImage(url){
  return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Image unavailable'));img.src=url;});
}
function pixels(img,w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,w,h);
  return ctx.getImageData(0,0,w,h);
}
const toSRGB=v=>255*(v<=.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-.055);
const clamp=v=>Math.min(1,Math.max(0,v));

// Preview of the observed red/display, green/belly, blue/flank,
// cyan/body, magenta/markings and yellow/detail mask convention.
// Continuous trilinear weights preserve anti-aliased transitions.
// This is not Unreal's original material graph or pattern-variation logic.
export async function createSkin(entry,stage,index,palette,url) {
  const pattern=choosePattern(entry,stage,index);
  const normal=choose(entry,new RegExp('^T_'+entry.name+'_N$','i'))??choose(entry,/_N$/i);
  const rac=choose(entry,/_RAC$/i);
  const tmc=choose(entry,/(?:_Mask_TMC|_TMC|_MaskTMC)$/i);
  const owned=[];
  const [pat,racImage,tmcImage,norm]=await Promise.all([
    pattern?loadImage(url(pattern.path)).catch(()=>null):null,
    rac?loadImage(url(rac.path)).catch(()=>null):null,
    tmc?loadImage(url(tmc.path)).catch(()=>null):null,
    normal?new THREE.TextureLoader().loadAsync(url(normal.path)).catch(()=>null):null
  ]);
  if(norm){norm.flipY=false;norm.colorSpace=THREE.NoColorSpace;owned.push(norm);}
  const cube=[palette.body,palette.maleDisplay,palette.underbelly,palette.detail,
    palette.flank,palette.markings,palette.body,palette.body];
  let map=null, roughnessMap=null;
  if(pat||racImage||tmcImage){
    const source=pat??racImage??tmcImage;
    const scale=Math.min(1,2048/Math.max(source.width,source.height));
    const w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale));
    const p=pat?pixels(pat,w,h):null, a=racImage?pixels(racImage,w,h):null, m=tmcImage?pixels(tmcImage,w,h):null;
    const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');
    const result=ctx.createImageData(w,h), d=result.data;
    for(let i=0;i<d.length;i+=4){
      let r=0,g=0,b=0;
      if(p){r=p.data[i]/255;g=p.data[i+1]/255;b=p.data[i+2]/255;}
      const weights=[(1-r)*(1-g)*(1-b),r*(1-g)*(1-b),(1-r)*g*(1-b),r*g*(1-b),
        (1-r)*(1-g)*b,r*(1-g)*b,(1-r)*g*b,r*g*b];
      const cavity=a? .38+.62*(a.data[i+1]/255)*(a.data[i+2]/255):1;
      for(let k=0;k<3;k++){
        let value=0;for(let j=0;j<8;j++)value+=cube[j][k]*weights[j];
        if(m)for(const [j,key] of ['teeth','mouth','claws'].entries()){
          const weight=m.data[i+j]/255;value=value*(1-weight)+palette[key][k]*weight;
        }
        d[i+k]=toSRGB(clamp(value*cavity));
      }
      d[i+3]=255;
    }
    ctx.putImageData(result,0,0);
    map=new THREE.CanvasTexture(c);map.flipY=false;map.colorSpace=THREE.SRGBColorSpace;owned.push(map);
    if(a){
      const c2=document.createElement('canvas');c2.width=w;c2.height=h;const ctx2=c2.getContext('2d');
      const rough=ctx2.createImageData(w,h);
      for(let i=0;i<d.length;i+=4){const v=a.data[i];rough.data[i]=rough.data[i+1]=rough.data[i+2]=v;rough.data[i+3]=255;}
      ctx2.putImageData(rough,0,0);roughnessMap=new THREE.CanvasTexture(c2);roughnessMap.flipY=false;roughnessMap.colorSpace=THREE.NoColorSpace;owned.push(roughnessMap);
    }
  }
  return {map,normalMap:norm,roughnessMap,owned,pattern:pattern?.name??null};
}
