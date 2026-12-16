// Apply the standard lossless glTF buffer codec without quantisation, filtering,
// vertex reordering, resampling, or a size-dependent fallback policy.
const extension = 'EXT_meshopt_compression';
const componentBytes = {5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
const components = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16};
const align = n => Math.ceil(n / 4) * 4;

function layout(view, accessors, indices) {
  if (!accessors.length) return null;
  const sizes = new Set(accessors.map(a => componentBytes[a.componentType] * components[a.type]));
  const stride = view.byteStride ?? (sizes.size === 1 ? [...sizes][0] : 0);
  const isIndex = accessors.every(a => indices.has(a));
  // These are the codec's supported layouts, not compression-size thresholds.
  if (!stride || view.byteLength % stride) return null;
  if (isIndex) {
    if (accessors.length !== 1 || ![2,4].includes(stride) ||
        accessors[0].type !== 'SCALAR' || ![5123,5125].includes(accessors[0].componentType) ||
        (accessors[0].byteOffset ?? 0) !== 0 ||
        accessors[0].count * stride !== view.byteLength) return null;
    return {stride,mode:'INDICES'};
  }
  if (stride % 4 || stride > 256) return null;
  return {stride,mode:'ATTRIBUTES'};
}

export function compressGlb(state, encoder) {
  const {doc} = state;
  // Each source view lives inside a single geometry or packed clip buffer.
  // Locate the source segment instead of duplicating the whole model.
  let offset=0;
  const segments=state.parts.map(bytes => {
    const segment={start:offset,end:offset+bytes.length,bytes};
    offset=segment.end;
    return segment;
  });
  function readView(start,length) {
    let lo=0,hi=segments.length;
    while (lo<hi) {
      const mid=(lo+hi)>>>1;
      if (segments[mid].end<=start) lo=mid+1;
      else hi=mid;
    }
    const segment=segments[lo];
    return segment.bytes.subarray(start-segment.start,start-segment.start+length);
  }
  const byView = new Map(), indices = new Set();
  for (const mesh of doc.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      if (primitive.indices !== undefined) indices.add(doc.accessors[primitive.indices]);
    }
  }
  for (const accessor of doc.accessors ?? []) {
    if (accessor.bufferView === undefined) continue;
    if (!byView.has(accessor.bufferView)) byView.set(accessor.bufferView,[]);
    byView.get(accessor.bufferView).push(accessor);
  }
  const output = {doc,parts:[],length:0};
  let fallbackLength = 0;
  function append(bytes) {
    const padding = align(output.length)-output.length;
    if (padding) output.parts.push(Buffer.alloc(padding));
    output.length += padding;
    const offset = output.length;
    output.parts.push(bytes);
    output.length += bytes.length;
    return offset;
  }
  for (const [i,view] of (doc.bufferViews ?? []).entries()) {
    const start = view.byteOffset ?? 0;
    const bytes = readView(start,view.byteLength);
    const format = layout(view,byView.get(i) ?? [],indices);
    if (!format) {
      view.byteOffset = append(bytes);
      continue;
    }
    const {stride,mode} = format;
    const count = bytes.length/stride;
    const encoded = Buffer.from(encoder.encodeGltfBuffer(bytes,count,stride,mode));
    const offset = append(encoded);
    view.extensions = {...view.extensions,[extension]:{
      buffer:0,byteOffset:offset,byteLength:encoded.length,
      byteStride:stride,count,mode,filter:'NONE'
    }};
    view.buffer = 1;
    view.byteOffset = fallbackLength;
    fallbackLength += align(bytes.length);
  }
  if (fallbackLength) {
    doc.buffers.push({byteLength:fallbackLength,extensions:{[extension]:{fallback:true}}});
    doc.extensionsUsed = [...new Set([...(doc.extensionsUsed ?? []),extension])];
    doc.extensionsRequired = [...new Set([...(doc.extensionsRequired ?? []),extension])];
  }
  return output;
}
