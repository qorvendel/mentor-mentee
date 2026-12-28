import fs from 'node:fs';
import path from 'node:path';

const EXPECTED_CLIPS = [
  'idle',
  'greeting',
  'thinking',
  'speaking',
  'listening',
  'pointing',
  'explaining',
  'thumbs_up',
  'celebration',
  'success',
  'error',
  'sleeping',
  'working',
  'calm',
];

function parseGlbJson(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error(`GLB too small: ${filePath}`);
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'glTF') throw new Error(`Invalid GLB magic "${magic}" in ${filePath}`);
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new Error(`Unexpected glTF version ${version} in ${filePath}`);
  const chunkLen = buf.readUInt32LE(12);
  const chunkType = buf.toString('ascii', 16, 20);
  if (chunkType !== 'JSON') throw new Error(`First chunk is not JSON in ${filePath}`);
  const jsonStr = buf.toString('utf8', 20, 20 + chunkLen);
  return JSON.parse(jsonStr);
}

const zaraDir = path.resolve(process.cwd(), 'frontend/public/assets/zara');
const blendPath = path.join(zaraDir, 'zara.blend');
const glbPath = path.join(zaraDir, 'zara.glb');

if (!fs.existsSync(blendPath) || fs.statSync(blendPath).size === 0) {
  throw new Error(`Missing or empty zara.blend at ${blendPath}`);
}
if (!fs.existsSync(glbPath) || fs.statSync(glbPath).size === 0) {
  throw new Error(`Missing or empty zara.glb at ${glbPath}`);
}

const gltf = parseGlbJson(glbPath);
const animNames = (gltf.animations || []).map((a) => a.name);
const missing = EXPECTED_CLIPS.filter((c) => !animNames.includes(c));
if (missing.length > 0) {
  throw new Error(`zara.glb is missing animation clips: ${missing.join(', ')}`);
}

for (const anim of gltf.animations) {
  if (!anim.channels || anim.channels.length === 0) {
    throw new Error(`Animation "${anim.name}" has 0 channels`);
  }
}

for (const clip of EXPECTED_CLIPS) {
  const clipPath = path.join(zaraDir, 'animations', `${clip}.glb`);
  if (!fs.existsSync(clipPath) || fs.statSync(clipPath).size === 0) {
    throw new Error(`Missing individual clip GLB: ${clipPath}`);
  }
  const clipGltf = parseGlbJson(clipPath);
  const clipAnims = (clipGltf.animations || []).map((a) => a.name);
  if (!clipAnims.includes(clip)) {
    throw new Error(`Individual clip ${clipPath} does not contain "${clip}" (found: ${clipAnims.join(', ')})`);
  }
}

console.log(
  JSON.stringify(
    {
      blendBytes: fs.statSync(blendPath).size,
      glbBytes: fs.statSync(glbPath).size,
      meshes: (gltf.meshes || []).length,
      materials: (gltf.materials || []).length,
      nodes: (gltf.nodes || []).length,
      skins: (gltf.skins || []).length,
      animationsCount: animNames.length,
      animations: animNames,
      individualClipCount: EXPECTED_CLIPS.length,
    },
    null,
    2
  )
);
