/* The prompt that "Copy agent prompt" puts on the clipboard. A visitor pastes it into their coding agent, which sets anatomy
   up on the repository it runs in. GET_ANATOMY is the step to change once anatomy is published as a package. */
var SOURCE = 'https://github.com/petekp/anatomy';
var GET_ANATOMY = 'Clone ' + SOURCE + ' into a folder outside this repository. Run npm ci in its adapters/typescript and prototypes/map-inbox folders. Run the commands below from the root of that clone, unless a step names another folder.';

export var AGENT_PROMPT = [
  'Set up anatomy for the repository in this folder. anatomy draws a map of a codebase: its packages, modules and files, and the links between them.',
  '',
  '1. Get anatomy. ' + GET_ANATOMY,
  '2. Read docs/skill/SKILL.md in the clone and follow it. docs/adapter.md and docs/format.md are the contract it points to.',
  '3. The TypeScript adapter reads TypeScript and JavaScript. For another language, write an adapter first, as steps 1 to 3 of the skill say. If you cannot, stop and tell me which language needs one.',
  '4. Write the config folder for this repository at configs/<name>/ in the clone, as step 4 of the skill says. <name> is this repository\'s name, in lower case. Read the code before you write the descriptions.',
  '5. Build and check the data at this repository\'s last commit:',
  '   node tools/anatomy/anatomy.mjs build --repo <this repository> --commit HEAD --config configs/<name> --out prototypes/map-inbox/data/<name>.json --js prototypes/map-inbox/data/<name>.js',
  '   node tools/check.mjs --data prototypes/map-inbox/data/<name>.json --repo <this repository> --config configs/<name>',
  '   Fix what the check reports and build again until nothing fails.',
  '   Then color the signatures with npm run highlight -- <name>, in prototypes/map-inbox. If that fails, go on: the Map draws without the colors.',
  '6. Run node tools/anatomy/anatomy.mjs serve, with --port <port> if port 4173 is taken. Open map.html?repo=<name> at the address it prints.',
  '7. Tell me what step 5 of the skill asks for, and which descriptions you are least sure of.',
  '',
  'anatomy reads the repository through Git, so the Map shows the last commit. It writes nothing in this repository.'
].join('\n');
