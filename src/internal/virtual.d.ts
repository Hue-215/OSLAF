// integration が提供する仮想モジュール（src/index.ts）
declare module 'virtual:oslaf/curriculum' {
  const curriculum: import('./curriculum.ts').Curriculum;
  export default curriculum;
}
