// Minimal shim to avoid TypeScript parsing errors in upstream @google/genai d.ts
declare module '@google/genai' {
    const genai: any;
    export default genai;
}
