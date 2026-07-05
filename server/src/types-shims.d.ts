declare module "@aivis/shared-types" {
  export * from "../../shared/types/index.ts";
}

declare module "@aivis/shared-types/*" {
  const whatever: any;
  export = whatever;
}

declare module "@shared/types" {
  export * from "../../shared/types/index.ts";
}

declare module "@shared/types/*" {
  const whatever: any;
  export = whatever;
}
