declare module 'sql.js' {
  export interface SqlJsStatement {
    bind(params?: (string | number | Uint8Array | null)[]): boolean;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): void;
  }

  export interface Database {
    run(sql: string, params?: (string | number | Uint8Array | null)[]): Database;
    prepare(sql: string): SqlJsStatement;
    export(): Uint8Array;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer) => Database;
  }

  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
