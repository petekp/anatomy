/* The prompt that "Copy agent prompt" puts on the clipboard. A visitor pastes it into their coding agent, which sets anatomy
   up on the repository it runs in. */
var ANATOMY = 'npx --yes @petepetrash/anatomy';

export var AGENT_PROMPT = [
  'Set up anatomy for the repository in this folder. anatomy draws a map of a codebase: its packages, modules and files, and the links between them.',
  '',
  '1. anatomy is the npm package @petepetrash/anatomy. It needs Node 22 or later and Git, and the repository needs at least one commit. Run each command below as ' + ANATOMY + ' <command>, from this repository\'s root. Add --help to any command for its options.',
  '2. Run ' + ANATOMY + ' docs. It prints where the skill and the contract docs are. Read the skill and follow it. docs/adapter.md and docs/format.md are the contract it points to. For TypeScript or JavaScript, also read the TypeScript adapter\'s README, which lists its settings.',
  '3. anatomy reads TypeScript and JavaScript. For another language, write an adapter first, as steps 1 to 3 of the skill say. If you cannot, stop and tell me which language needs one.',
  '4. Run ' + ANATOMY + ' init. It writes a first .anatomy/config.json for this repository. Edit it and write .anatomy/descriptions.json, as step 4 of the skill says. Read the code before you write the descriptions.',
  '5. Build and check the data at this repository\'s last commit:',
  '   ' + ANATOMY + ' build',
  '   ' + ANATOMY + ' check',
  '   Fix what the check reports and build again until its last line says "No check failed".',
  '   Then color the signatures with ' + ANATOMY + ' highlight.',
  '6. Run ' + ANATOMY + ' serve, with --port <port> if port 4173 is taken. It keeps running, and it prints the address it serves on. If you can keep it running after your turn ends, open that address and tell me the port it printed. If you cannot, because your commands end when you do, do not start it. Give me the exact command to run in my own terminal, with the --port you chose if any.',
  '7. Tell me what step 5 of the skill asks for, and which descriptions you are least sure of.',
  '',
  'anatomy reads the repository through Git, so the Map shows the last commit. It writes only in .anatomy/. .anatomy/config.json and .anatomy/descriptions.json belong in Git with the code, so leave them for me to commit. The built data goes in .anatomy/data/, which Git ignores.'
].join('\n');
