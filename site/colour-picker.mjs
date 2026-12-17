import * as THREE from 'three';
import {$} from './ui.mjs';

const clamp=value=>Math.max(0,Math.min(1,value));
const hue=(value)=>((value%1)+1)%1;
function hslToRgb([h,s,l]){
  const a=s*Math.min(l,1-l);
  return [0,8,4].map(n=>{
    const k=(n+12*h)%12;
    return l-a*Math.max(-1,Math.min(k-3,9-k,1));
  });
}
function rgbToHsl([r,g,b],previousHue=0){
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
  let h=previousHue;
  if(d)h=hue((max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)/6);
  return [h,d?clamp(d/(1-Math.abs(2*l-1))):0,l];
}
const linearFromDisplay=rgb=>new THREE.Color().setRGB(...rgb,THREE.SRGBColorSpace).toArray();
const displayFromLinear=rgb=>new THREE.Color(...rgb).convertLinearToSRGB().toArray().map(clamp);
const hexFromLinear=rgb=>'#'+new THREE.Color(...rgb).getHexString().toUpperCase();

function drag(element,callback){
  element.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    element.setPointerCapture(event.pointerId);
    callback(event);
  });
  element.addEventListener('pointermove',event=>{
    if(element.hasPointerCapture(event.pointerId))callback(event);
  });
}

export function createColourPicker(onChange,onModeChange){
  const wheel=$('colourWheel'),marker=$('colourWheelMarker'),brightness=$('colourBrightness');
  const hex=$('colourHex'),preview=$('colourPreview'),gradient=$('colourGradient');
  const gradientMarker=$('colourGradientMarker'),gradientStatus=$('colourGradientStatus');
  const rgbFields=['R','G','B'].map(channel=>$('colour'+channel));
  const values=wheel.getContext('2d'),samples=gradient.getContext('2d',{willReadFrequently:true});
  const imageData=values.createImageData(wheel.width,wheel.height);
  const gradientCache=new Map();
  let hsl=[0,0,1],linear=[1,1,1],gradientURL=null,gradientReady=false,request=0,enabled=false;
  let wheelLightness=null;
  // At half lightness, the wheel spans neutral grey to fully saturated hues.
  // The other lightness levels interpolate this image towards black or white.
  for(let y=0;y<wheel.height;y++)for(let x=0;x<wheel.width;x++){
    const dx=(x+.5)/wheel.width*2-1,dy=(y+.5)/wheel.height*2-1;
    const s=clamp(Math.hypot(dx,dy)),i=(y*wheel.width+x)*4;
    const rgb=hslToRgb([hue(Math.atan2(dy,dx)/(2*Math.PI)+.25),s,.5]);
    imageData.data.set([...rgb.map(v=>Math.round(v*255)),255],i);
  }
  function drawWheel(lightness){
    if(wheelLightness===lightness)return;
    wheelLightness=lightness;
    values.putImageData(imageData,0,0);
    values.fillStyle=lightness<.5?'#000':'#fff';
    values.globalAlpha=Math.abs(2*lightness-1);
    values.fillRect(0,0,wheel.width,wheel.height);
    values.globalAlpha=1;
  }

  function syncFields(skip=null){
    const value=hexFromLinear(linear);
    preview.style.backgroundColor=value;
    preview.setAttribute('aria-label',value);
    const angle=(hsl[0]-.25)*2*Math.PI;
    marker.style.left=(50+50*hsl[1]*Math.cos(angle))+'%';
    marker.style.top=(50+50*hsl[1]*Math.sin(angle))+'%';
    brightness.value=String(hsl[2]);
    brightness.parentElement.style.setProperty('--bright-colour','rgb('+hslToRgb([hsl[0],hsl[1],.5]).map(v=>Math.round(v*255)).join(' ')+')');
    drawWheel(hsl[2]);
    if(skip!==hex)hex.value=value;
    for(let i=0;i<3;i++)if(skip!==rgbFields[i])rgbFields[i].value=linear[i].toFixed(6);
  }
  function change(rgb,{fromHSL=false,skip=null,fromGradient=false}={}){
    linear=rgb.map(clamp);
    if(!fromHSL)hsl=rgbToHsl(displayFromLinear(linear),hsl[0]);
    if(!fromGradient)gradientMarker.hidden=true;
    syncFields(skip);
    onChange([...linear]);
  }
  function changeHSL(next){
    hsl=next;
    change(linearFromDisplay(hslToRgb(hsl)),{fromHSL:true});
  }
  drag(wheel,event=>{
    if(!enabled)return;
    const r=wheel.getBoundingClientRect(),dx=(event.clientX-r.left)/r.width*2-1,dy=(event.clientY-r.top)/r.height*2-1;
    changeHSL([hue(Math.atan2(dy,dx)/(2*Math.PI)+.25),clamp(Math.hypot(dx,dy)),hsl[2]]);
  });
  brightness.addEventListener('input',()=>{
    if(enabled)changeHSL([hsl[0],hsl[1],Number(brightness.value)]);
  });
  hex.addEventListener('input',()=>{
    const raw=hex.value.trim().replace(/^#/,'');
    if(/^[0-9a-f]{6}$/i.test(raw))change(new THREE.Color('#'+raw).toArray(),{skip:hex});
  });
  hex.addEventListener('blur',()=>syncFields());
  $('copyColour').addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(hexFromLinear(linear));}
    catch{hex.select();}
  });
  for(const [i,field] of rgbFields.entries()){
    field.addEventListener('input',()=>{
      if(field.value.trim()===''||!Number.isFinite(field.valueAsNumber))return;
      const next=[...linear];next[i]=clamp(field.valueAsNumber);
      change(next,{skip:field});
    });
    field.addEventListener('blur',()=>syncFields());
  }
  const buttons=[$('customColourTab'),$('paletteColourTab')];
  function tab(index){
    for(const [i,button] of buttons.entries())button.setAttribute('aria-selected',String(index===i));
    $('customColourPanel').hidden=index!==0;
    $('paletteColourPanel').hidden=index!==1;
  }
  buttons.forEach((button,index)=>button.addEventListener('click',()=>{if(button.getAttribute('aria-selected')==='true')return;tab(index);onModeChange(index===1);}));
  tab(0);
  syncFields();
  drag(gradient,event=>{
    if(!enabled||!gradientReady)return;
    const r=gradient.getBoundingClientRect(),u=clamp((event.clientX-r.left)/r.width),v=clamp((event.clientY-r.top)/r.height);
    const x=Math.min(gradient.width-1,Math.floor(u*gradient.width)),y=Math.min(gradient.height-1,Math.floor(v*gradient.height));
    const data=gradientCache.get(gradientURL).pixels.data,i=(y*gradient.width+x)*4;
    const [red,green,blue]=data.subarray(i,i+3);
    gradientMarker.style.left=(x+.5)/gradient.width*100+'%';
    gradientMarker.style.top=(y+.5)/gradient.height*100+'%';
    gradientMarker.hidden=false;
    change(linearFromDisplay([red/255,green/255,blue/255]),{fromGradient:true});
  });
  function loadGradient(url){
    if(!gradientCache.has(url)){
      const image=new Image();
      const record={image,ready:false,promise:null,pixels:null};
      record.promise=new Promise(resolve=>{
        image.onload=()=>{
          try{
            const canvas=document.createElement('canvas');
            canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
            const context=canvas.getContext('2d',{willReadFrequently:true});
            context.drawImage(image,0,0);
            record.pixels=context.getImageData(0,0,canvas.width,canvas.height);
            record.ready=true;resolve(record);
          }catch(error){console.warn('Palette could not be sampled',url,error);gradientCache.delete(url);resolve(null);}
        };
        image.onerror=()=>{resolve(null);gradientCache.delete(url);};
        image.src=url;
      });
      gradientCache.set(url,record);
    }
    return gradientCache.get(url);
  }
  // Project to a real gradient sample, using display-space RGB distance.
  function nearestSample(record,rgb){
    if(!record?.pixels)return null;
    const target=displayFromLinear(rgb).map(v=>v*255);
    const {data,width}=record.pixels;
    let best=-1,minimum=Infinity;
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]===0)continue;
      const distance=(data[i]-target[0])**2+(data[i+1]-target[1])**2+(data[i+2]-target[2])**2;
      if(distance<minimum){best=i;minimum=distance;if(distance<1e-8)break;}
    }
    if(best<0)return null;
    const pixel=best/4;
    return {colour:linearFromDisplay(Array.from(data.subarray(best,best+3),v=>v/255)),x:(pixel%width+.5)/width,y:(Math.floor(pixel/width)+.5)/record.pixels.height,distance:minimum};
  }
  function nearestColour(url,rgb){
    const record=loadGradient(url);
    const project=r=>nearestSample(r,rgb)?.colour??null;
    return record.ready?project(record):record.promise.then(project);
  }
  function markGradient(){
    const sample=nearestSample(gradientCache.get(gradientURL),linear);
    gradientMarker.hidden=!gradientReady||!sample||sample.distance>1e-5;
    if(!gradientMarker.hidden){
      gradientMarker.style.left=(sample.x*100)+'%';
      gradientMarker.style.top=(sample.y*100)+'%';
    }
  }
  function preload(urls){
    for(const url of new Set(urls))loadGradient(url);
  }
  function setGradient(url){
    if(url===gradientURL)return;
    gradientURL=url;gradientReady=false;gradient.hidden=true;gradientMarker.hidden=true;
    const token=++request;
    gradientStatus.textContent=url?'Loading palette…':'No gradient for this colour';
    if(!url)return;
    const draw=record=>{
      if(token!==request)return;
      if(!record){gradientStatus.textContent='Palette unavailable';return;}
      const image=record.image;
      gradient.width=image.naturalWidth;gradient.height=image.naturalHeight;
      samples.putImageData(record.pixels,0,0);
      gradientReady=true;gradient.hidden=false;gradientStatus.textContent='';markGradient();
    };
    const record=loadGradient(url);
    if(record.ready)draw(record);else record.promise.then(draw);
  }
  return {
    setColour(rgb){
      if(rgb.every((value,i)=>value===linear[i]))return;
      linear=[...rgb];hsl=rgbToHsl(displayFromLinear(linear),hsl[0]);
      syncFields();markGradient();
    },
    setGradient, preload, nearestColour,
    setEnabled(value,visible){
      enabled=value;$('skinColourPicker').hidden=!visible;
    },
  };
}
