declare module "@aivis/shared-types" {
  export * from "../../shared/types/index.js";
}

declare module "@aivis/shared-types/*" {
  const whatever: any;
  export = whatever;
}
