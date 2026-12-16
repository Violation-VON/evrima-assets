import * as THREE from 'three';
import {$, setOptions} from './ui.mjs';
import {colourNames, materialPalette, initialPalette, inputPalette, effectivePalette, mergeSelections} from './skin-palette.mjs';
import {nativePatternIndex, patterns, SkinPreview} from './skin-renderer.mjs';
import {decodeSkinCode, encodeSkinCode} from './skin-code.mjs';

// Skin inputs, native code and preview textures have a separate lifetime.
export function createSkinController({getEntries, getModel, getMaterials, assetURL}) {
  let selected = null;
  let skinPreview = null;
  let preparedSkin = null;
  let skinRequest = 0;
  let importedCode = null;
  let editingCode = false;
  const selections = {};
  let defaults = {};
  let palette = initialPalette(defaults);

  function dispose() {
    skinRequest++;
    skinPreview?.dispose();
    skinPreview = null;
    preparedSkin = null;
  }

  function prepare(renderer) {
    const preview = new SkinPreview(selected, renderer, assetURL, palette);
    skinPreview = preview;
    const index = Number($('pattern').value);
    return {index, preparation: preview.prepare(index)};
  }

  function setPrepared(prepared) {
    preparedSkin = prepared;
  }

  function setGrowth(growth) {
    skinPreview?.setGrowth(growth);
  }

  function setSex(female) {
    skinPreview?.setSex(female);
    $('skin-maleDisplay').disabled = female;
  }

  function showSkinStage() {
    if(!getModel()||!skinPreview||!preparedSkin)return;
    skinPreview.setSex($('sex').value==='female');
    skinPreview.show(preparedSkin,Number($('growth').value)/100,getMaterials(),palette);
  }
  async function applyDefaultSkin() {
    if(!getModel()||!skinPreview)return;
    const id=++skinRequest, preview=skinPreview;
    const prepared=await preview.prepare(Number($('pattern').value));
    if(id!==skinRequest||preview!==skinPreview||!prepared)return;
    preparedSkin=prepared;
    showSkinStage();
  }
  const codeSections={'male display':'maleDisplay',markings:'markings',flank:'flank',body:'body',underbelly:'underbelly',teeth:'teeth',mouth:'mouth',claws:'claws',accents:'detail',accent:'detail',detail:'detail',eyes:'eyes'};
  function patternChoice(){return selected?patterns(selected)[Number($('pattern').value)]:null;}
  function themeChoice(){return patternChoice()?.row?.Value?.Theme?.[Number($('skinTheme').value)];}
  function themeRegions(theme=themeChoice()){
    return theme
      ? new Set((theme.Value?.ColorsBySection ?? []).map(section => codeSections[section.Key.toLowerCase()]).filter(Boolean))
      : new Set(Object.keys(defaults));
  }
  function syncColourInputs(){
    const inputs=inputPalette(defaults,selections);
    for(const key of colourNames)$('skin-'+key).value='#'+new THREE.Color(...inputs[key]).getHexString();
  }
  function optionalSections(theme=themeChoice()){
    const sections=themeRegions(theme);
    return ['detail','claws','mouth','teeth','eyes'].filter(k=>sections.has(k));
  }
  function updateThemes(preferred=0){
    const themes=patternChoice()?.row?.Value?.Theme??[];
    setOptions($('skinTheme'),themes.map((t,i)=>[String(i),t.Key]),themes.length?undefined:'Unavailable');
    if(themes.length)$('skinTheme').value=String(themes[preferred]?preferred:0);
    const regions=themeRegions();
    palette=effectivePalette(defaults,selections,regions);
    for(const name of colourNames)$('skin-'+name).parentElement.hidden=!regions.has(name);
    syncColourInputs();
  }
  function configureSkin(entry){
    selected = entry;
    editingCode = false;
    const options=patterns(entry);
    setOptions($('pattern'),options.map((p,i)=>[String(i),p.name]));
    for(const option of $('pattern').options)if(!options[Number(option.value)]?.adult)option.disabled=true;
    const base=entry.skinBindings?.Adult_Base_ColorOverlay?.path;
    const preferred=options.findIndex(t=>base&&t.adult?.path==='assets/'+base),first=options.findIndex(t=>t.adult);
    $('pattern').value=String(preferred>=0?preferred:Math.max(0,first));
    defaults=materialPalette(entry);
    palette=initialPalette(defaults);
    $('skinDefaultNote').textContent=defaults.body?'':'Native material colours unavailable; showing a neutral preview.';
    importedCode=null;$('skinVariation').value='1';
    updateThemes();refreshSkinCode();
  }
  function colourControls(){
    for(const name of colourNames){
      const label=document.createElement('label');label.className='swatch';
      const title=document.createElement('span');title.textContent=name==='detail'?'Accents':name.replace(/([A-Z])/g,' $1');
      const input=document.createElement('input');input.type='color';input.id='skin-'+name;
      label.hidden=true;
      input.value='#ffffff';
      const update=()=>{if(label.hidden)return;selections[name]=new THREE.Color(input.value).toArray();palette=effectivePalette(defaults,selections,themeRegions());syncCodeFromControls();showSkinStage();};
      input.addEventListener('input',update);input.addEventListener('change',update);
      label.append(title,input);$('skinColours').append(label);
    }
  }
  function refreshSkinCode(){
    if(!selected||editingCode)return;
    $('skinCode').removeAttribute('aria-invalid');
    const pattern=nativePatternIndex(patternChoice()),output=$('skinCode'),error=$('skinCodeError');
    if(pattern===null||!themeChoice()){
      output.value='Native skin code unavailable for this pattern';$('copySkin').disabled=true;
      error.textContent='No matching native skin-table entry.';return;
    }
    const variation=Number($('skinVariation').value),theme=Number($('skinTheme').value);
    const previous=importedCode?.species.toLowerCase()===selected.name.toLowerCase()&&importedCode.pattern===pattern&&importedCode.theme===theme?importedCode:null;
    try{
      const alpha=Object.fromEntries(Object.entries(previous?.alpha??{}).filter(([key])=>themeRegions().has(key)));
      output.value=encodeSkinCode({species:selected.name,pattern,variation,theme,colours:palette,alpha,extra:previous?.extra,extraNames:previous?.extraNames===null?null:optionalSections()});
      $('copySkin').disabled=false;error.textContent=previous?.extraNames===null?'Extra colour blocks preserved.':'';
    }catch(e){output.value='Cannot encode current skin';error.textContent=e.message;$('copySkin').disabled=true;}
  }
  function syncCodeFromControls(){
    editingCode=false;
    refreshSkinCode();
  }
  function applyCodeValues(code,pattern,theme,sourceTheme,sameSpecies){
    $('pattern').value=String(pattern);updateThemes(theme);$('skinVariation').value=String(code.variation);
    const names=sourceTheme?optionalSections(sourceTheme):null;
    if(names&&names.length===code.extra.length){
      code.extraNames=names;
      for(let j=0;j<names.length;j++){
        code.colours[names[j]]=new THREE.Color('#'+code.extra[j].slice(0,6)).toArray();
        code.alpha[names[j]]=code.extra[j].slice(6,8);
      }
    }else{
      code.extraNames=null;
      // Do not transfer optional colours inferred using an incompatible schema.
      for(const key of ['detail','claws','mouth','teeth','eyes'])delete code.colours[key];
    }
    const targetExtras=optionalSections();
    importedCode=sameSpecies?code:{...code,species:selected.name,pattern:nativePatternIndex(patternChoice()),theme,
      extraNames:targetExtras,extra:[]};
    // Import only explicitly represented, editable colours; never erase saved input values.
    const regions=themeRegions();
    const sourceRegions=sourceTheme?themeRegions(sourceTheme):new Set(Object.keys(code.colours));
    mergeSelections(selections,code.colours,new Set([...regions].filter(key=>sourceRegions.has(key))));
    palette=effectivePalette(defaults,selections,regions);
    syncColourInputs();
  }
  function editSkinCode(){
    editingCode=true;
    const field=$('skinCode'),error=$('skinCodeError');
    try{
      const code=decodeSkinCode(field.value);
      if(!selected)throw Error('Select a species first');
      const sameSpecies=code.species.toLowerCase()===selected.name.toLowerCase();
      const source=getEntries().find(e=>e.name.toLowerCase()===code.species.toLowerCase());
      const sourceTheme=source?patterns(source).find(t=>t.nativeIndex===code.pattern)?.row?.Value?.Theme?.[code.theme]:null;
      const options=patterns(selected);
      let pattern=options.findIndex(t=>t.nativeIndex===code.pattern&&t.adult);
      if(pattern<0){
        if(sameSpecies)throw Error('Pattern unavailable for '+selected.name);
        pattern=Number($('pattern').value);
      }
      const themes=options[pattern]?.row?.Value?.Theme??[];
      let theme=code.theme;
      if(!themes[theme]){
        if(sameSpecies)throw Error('Theme unavailable for this pattern');
        const current=Number($('skinTheme').value);
        theme=themes[current]?current:0;
      }
      if(!themes[theme])throw Error('No native skin table for '+selected.name);
      field.removeAttribute('aria-invalid');$('copySkin').disabled=false;
      const changed=Number($('pattern').value)!==pattern;
      applyCodeValues(code,pattern,theme,sourceTheme,sameSpecies);
      showSkinStage();
      if(changed)applyDefaultSkin();
      // Re-encode the rendered palette so omitted channels cannot retain stale code values.
      editingCode=false;refreshSkinCode();
    }catch(e){
      field.setAttribute('aria-invalid','true');
      $('copySkin').disabled=true;error.textContent=e.message;
    }
  }

  function bindControls() {
    $('pattern').addEventListener('change',()=>{updateThemes();syncCodeFromControls();showSkinStage();applyDefaultSkin();});
    $('skinVariation').addEventListener('input',syncCodeFromControls);$('skinTheme').addEventListener('change',()=>{updateThemes(Number($('skinTheme').value));syncCodeFromControls();showSkinStage();});
    $('skinCode').addEventListener('input',editSkinCode);
    $('copySkin').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('skinCode').value);}catch{$('skinCode').select();}});
    colourControls();
  }

  return {
    dispose, prepare, setPrepared, setGrowth, setSex, bindControls,
    configure: configureSkin,
    show: showSkinStage,
    refreshCode: refreshSkinCode,
    applyPattern: applyDefaultSkin,
    get palette() { return palette; },
  };
}
