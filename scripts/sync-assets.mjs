import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const library = join(root, 'assets-library');
const output = join(root, 'games/shuttle-simulator/public/assets');

const kenney = (name, version, models) => ({
  name,
  source: `start-here/${name}/${version}/extracted`,
  folder: 'Models/GLB format',
  models,
  companions: ['Textures/colormap.png'],
});
const packs = [
  {
    name: 'shuttle-kit', source: 'shuttle-kit/shuttle-kit', folder: 'models',
    models: ['minibus-blue.glb'], companions: [], license: 'License-Kenney-Car-Kit.txt',
  },
  kenney('kenney-car-kit', '3.1', ['van.glb', 'taxi.glb', 'sedan.glb']),
  kenney('kenney-mini-characters', '1.0', ['character-female-b.glb', 'character-male-c.glb']),
  kenney('kenney-road-block-kit', '2.0', ['grass-road.glb', 'grass-road-corner.glb']),
  {
    ...kenney('kenney-city-kit-roads', '2.1', [
      'road-sign-stop.glb', 'road-roundabout.glb', 'sign-highway-wide.glb',
      'bridge-pillar-wide.glb', 'construction-barrier.glb', 'construction-cone.glb',
    ]),
    source: 'city-set/kenney-city-kit-roads/2.1/extracted',
    alternateLicense: 'start-here/kenney-city-kit-roads/2.1/extracted/License.txt',
  },
  {
    name: 'kaykit-city-builder-bits', source: 'start-here/kaykit-city-builder-bits/1.0/extracted',
    folder: 'Assets/gltf', models: ['streetlight.gltf', 'bench.gltf'],
    companions: ['streetlight.bin', 'bench.bin', 'citybits_texture.png'],
  },
];

// Treat the extracted packs as data. Only these local paths may be copied or referenced.
function copyPlan(source, destination) {
  if (realpathSync(source) !== source) throw new Error(`Unexpected asset symlink: ${source}`);
  return { source, destination: join(output, destination), data: readFileSync(source) };
}

const files = packs.flatMap(({ name, source, folder, models, companions, license = 'License.txt', alternateLicense }) => {
  const base = join(library, source);
  const assets = models.map((model) => {
    const file = copyPlan(join(base, folder, model), join(name, model));
    const { data } = file;
    const json = JSON.parse(model.endsWith('.glb') ? data.subarray(20, 20 + data.readUInt32LE(12)) : data);
    const uris = [...(json.buffers ?? []), ...(json.images ?? [])].flatMap(({ uri }) => uri === undefined ? [] : [uri]);
    if (uris.some((uri) => !companions.includes(uri)) ||
        json.extensionsUsed?.some((extension) => extension !== 'KHR_texture_transform')) {
      throw new Error(`Unexpected model dependency: ${file.source}`);
    }
    return file;
  });
  const licencePath = join(base, license);
  const licenceSource = alternateLicense && !existsSync(licencePath) ? join(library, alternateLicense) : licencePath;
  return [
    ...assets,
    ...companions.map((file) => copyPlan(join(base, folder, file), join(name, file))),
    copyPlan(licenceSource, join(name, 'License.txt')),
  ];
});

for (const { data, destination } of files) {
  let folder = root;
  for (const segment of relative(root, dirname(destination)).split('/')) {
    folder = join(folder, segment);
    const entry = lstatSync(folder, { throwIfNoEntry: false });
    if (!entry) mkdirSync(folder);
    else if (!entry.isDirectory()) throw new Error(`Expected an output directory: ${folder}`);
  }
  const entry = lstatSync(destination, { throwIfNoEntry: false });
  if (entry && (!entry.isFile() || entry.nlink !== 1)) throw new Error(`Unexpected output file: ${destination}`);
  writeFileSync(destination, data);
}

console.log(`Synced ${files.length} files (${files.reduce((sum, file) => sum + file.data.length, 0)} bytes).`);
