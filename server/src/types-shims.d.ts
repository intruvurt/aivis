declare module "@aivis/shared-types" {
  export * from "../../shared/types";
}

declare module "@aivis/shared-types/*" {
  const whatever: any;
  export = whatever;
}

declare module "@shared/types" {
  export * from "../../shared/types";
}

declare module "@shared/types/*" {
  const whatever: any;
  export = whatever;
}
