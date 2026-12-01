/* A pattern in descriptions.json's pathNames and pathsPassedIn matches a path as the links show it, with * for any run of
   characters. anatomy build and the checker both match with it. */
export const pathPattern = p => new RegExp(`^${p.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^]*')}$`)
