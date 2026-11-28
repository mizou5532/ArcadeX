// electron-vite : `import x from '…?asset'` donne le chemin du fichier copié avec l'appli.
declare module '*?asset' {
  const path: string;
  export default path;
}
