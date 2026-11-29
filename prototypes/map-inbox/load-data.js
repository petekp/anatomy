/* ?repo=<name> draws data/<name>.js and its signature colors, which anatomy build --js and npm run highlight write.
   With no name, the page draws Inbox's data, which also has what changed since a baseline commit. */
(function () {
  var asked = new URLSearchParams(location.search).get('repo');
  var repo = /^[a-z0-9][a-z0-9-]*$/.test(asked || '') ? asked : 'inbox';
  document.write('<script src="data/' + repo + '.js"><\/script><script src="data/' + repo + '-highlight.js"><\/script>' + (repo === 'inbox' ? '<script src="data/inbox-since.js"><\/script>' : ''));
})();
