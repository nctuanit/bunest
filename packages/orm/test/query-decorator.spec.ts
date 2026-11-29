import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  DecoratorRegistry,
  Injectable,
  MetadataRegistry,
  Module,
  SetMetadata,
  createMethodAspectDecorator,
  type DecoratorRegistrySnapshot,
  type MethodAspectContext,
  type MethodAspectHandler,
} from "@bunest/core";
import { Test } from "@bunest/testing";
import {
  Column,
  CreateDateColumn,
  CrudRepository,
  DataSource,
  Entity,
  InjectRepository,
  ORM_QUERY_METADATA,
  OrmModule,
  PrimaryGeneratedColumn,
  Query,
  Repository,
  Transactional,
  compileOrmRepository,
  getOrmQueriesMetadata,
  getOrmQueryMetadata,
  type OrmDialect,
  type OrmDriverLike,
  type OrmQueryMetadata,
  type OrmQueryOptions,
  type OrmQueryResult,
  type OrmQueryReturnMode,
} from "../src/index";

function createRecordingDriver(dialect: OrmDialect): {
  driver: OrmDriverLike;
  calls: Array<{
    method: "query" | "execute";
    sql: string;
    params: readonly unknown[];
  }>;
} {
  const calls: Array<{
    method: "query" | "execute";
    sql: string;
    params: readonly unknown[];
  }> = [];

  const driver: OrmDriverLike = {
    dialect,
    isConnected: true,
    connect: async () => {},
    close: async () => {},
    isInTransaction: () => false,
    transaction: async (run) => run(driver),
    query: async <T = Record<string, unknown>>(
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<OrmQueryResult<T>> => {
      calls.push({ method: "query", sql, params });
      return {
        rows: [
          {
            id: 1,
            title: "Recorded",
            completed: 1,
            priority_score: 5,
          } as T,
        ],
        affectedRows: 1,
      };
    },
    execute: async (
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<OrmQueryResult> => {
      calls.push({ method: "execute", sql, params });
      return { rows: [], affectedRows: 3, lastInsertRowid: 9 };
    },
  };

  return { driver, calls };
}

@Entity("todos")
class Todo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: "text" })
  title: string;

  @Column({ type: "boolean", default: false })
  completed: boolean;

  @Column({ name: "priority_score", type: "integer", default: 0 })
  priorityScore: number;

  @Column({ type: "json", nullable: true })
  labels: string[] | null;

  @CreateDateColumn()
  createdAt: Date;
}

class TodoFilterDto {
  constructor(
    public readonly id: number,
    public readonly completed: boolean,
  ) {}
}

describe("@bunest/orm — @Query(...) decorator on @Repository(...) abstract classes", () => {
  let registrySnapshot: DecoratorRegistrySnapshot;

  beforeEach(() => {
    registrySnapshot = DecoratorRegistry.snapshot();
  });

  afterEach(() => {
    DecoratorRegistry.restore(registrySnapshot);
  });

  it("supports canonical property-field @Query syntax without !: or method bodies, with hydration and zero undefined shadowing", async () => {
    @Repository(Todo)
    abstract class TodoRepository extends CrudRepository<Todo, number> {
      abstract findAllByCompleted(completed: boolean): Promise<Todo[]>;

      @Query("SELECT * FROM todos WHERE completed = $1 ORDER BY id ASC")
      public findByCompletedSql: (completed: boolean) => Promise<Todo[]>;

      @Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })
      public findOneByIdSql: (params: { id: number }) => Promise<Todo | null>;

      @Query("UPDATE todos SET completed = :completed WHERE id = :id", {
        mode: "execute",
      })
      public markCompletedSql: (params: {
        id: number;
        completed: boolean;
      }) => Promise<number>;

      // Without explicit `public` modifier
      @Query("SELECT * FROM todos WHERE priority_score >= ? ORDER BY id ASC")
      findHighPriority: (minScore: number) => Promise<Todo[]>;

      // Readonly property declaration
      @Query("SELECT * FROM todos WHERE id = $1", { single: true })
      readonly fetchByIdSingle: (id: number) => Promise<Todo | null>;

      // Method decorator form remains supported gracefully
      @Query("SELECT * FROM todos WHERE title = :title", { mode: "one" })
      async findByTitleMethod(_params: { title: string }): Promise<Todo | null> {
        return null;
      }
    }

    // Metadata introspection works on class, prototype, and instance
    const metaOne: OrmQueryMetadata | undefined = getOrmQueryMetadata(
      TodoRepository,
      "findOneByIdSql",
    );
    expect(metaOne).toEqual({
      sql: "SELECT * FROM todos WHERE id = :id",
      options: { mode: "one" },
    });

    const allQueries = getOrmQueriesMetadata(TodoRepository);
    expect(Object.keys(allQueries).sort()).toEqual([
      "fetchByIdSingle",
      "findByCompletedSql",
      "findByTitleMethod",
      "findHighPriority",
      "findOneByIdSql",
      "markCompletedSql",
    ]);

    const ds = new DataSource({
      type: "sqlite",
      database: ":memory:",
      entities: [Todo],
      synchronize: true,
    });
    await ds.initialize();

    try {
      const repo = ds.getDeclarativeRepository(TodoRepository);

      // Verify compiled executors are bound directly as own functions (no undefined shadowing)
      expect(typeof repo.findByCompletedSql).toBe("function");
      expect(typeof repo.findOneByIdSql).toBe("function");
      expect(typeof repo.markCompletedSql).toBe("function");
      expect(
        Object.prototype.hasOwnProperty.call(repo, "findByCompletedSql"),
      ).toBe(true);
      expect(repo.findByCompletedSql.name).toBe("findByCompletedSql");
      expect(getOrmQueryMetadata(repo, "findByCompletedSql")?.sql).toBe(
        "SELECT * FROM todos WHERE completed = $1 ORDER BY id ASC",
      );
      expect(
        MetadataRegistry.getOwn<OrmQueryMetadata>(
          ORM_QUERY_METADATA,
          repo.findOneByIdSql,
        ),
      ).toEqual({
        sql: "SELECT * FROM todos WHERE id = :id",
        options: { mode: "one" },
      });

      const [t1, t2, t3] = await repo.saveMany([
        {
          title: "Write ORM @Query",
          completed: false,
          priorityScore: 10,
          labels: ["orm", "dx"],
        },
        {
          title: "Ship playground",
          completed: true,
          priorityScore: 5,
          labels: ["playground"],
        },
        {
          title: "Polish docs",
          completed: false,
          priorityScore: 2,
          labels: null,
        },
      ]);

      // Derived query coexists cleanly with @Query
      expect((await repo.findAllByCompleted(false)).map((t) => t.title)).toEqual([
        "Write ORM @Query",
        "Polish docs",
      ]);

      // Canonical positional $1 query defaults to "many" even for `findBy*` name!
      const openTodos = await repo.findByCompletedSql(false);
      expect(openTodos).toHaveLength(2);
      expect(openTodos[0]).toBeInstanceOf(Todo);
      expect(openTodos[0]!.completed).toBe(false);
      expect(openTodos[0]!.priorityScore).toBe(10);
      expect(openTodos[0]!.labels).toEqual(["orm", "dx"]);
      expect(openTodos[0]!.createdAt).toBeInstanceOf(Date);

      // Destructured invocation does not lose binding
      const { findByCompletedSql } = repo;
      const doneTodos = await findByCompletedSql(true);
      expect(doneTodos).toHaveLength(1);
      expect(doneTodos[0]!.id).toBe(t2!.id);
      expect(doneTodos[0]!.completed).toBe(true);

      // Canonical named :id query with mode: "one"
      const found = await repo.findOneByIdSql({ id: t1!.id });
      expect(found).toBeInstanceOf(Todo);
      expect(found?.title).toBe("Write ORM @Query");
      expect(await repo.findOneByIdSql({ id: 9999 })).toBeNull();

      // Canonical named :completed + :id write query with mode: "execute"
      const affected = await repo.markCompletedSql({
        id: t1!.id,
        completed: true,
      });
      expect(affected).toBe(1);
      expect((await repo.findOneByIdSql({ id: t1!.id }))?.completed).toBe(true);
      expect(
        await repo.markCompletedSql({ id: 9999, completed: false }),
      ).toBe(0);

      // DTO class instance & null-prototype object accepted for named params
      expect(
        await repo.markCompletedSql(new TodoFilterDto(t3!.id, true)),
      ).toBe(1);
      const nullProtoParams = Object.assign(Object.create(null) as Record<string, unknown>, {
        id: t3!.id,
      });
      expect(
        (await repo.findOneByIdSql(nullProtoParams as { id: number }))
          ?.completed,
      ).toBe(true);

      // Positional `?` placeholder
      const high = await repo.findHighPriority(5);
      expect(high.map((t) => t.id)).toEqual([t1!.id, t2!.id]);

      // `{ single: true }` shorthand
      expect((await repo.fetchByIdSingle(t2!.id))?.title).toBe(
        "Ship playground",
      );

      // Method-decorator form overrides dummy method body
      const byTitle = await repo.findByTitleMethod({
        title: "Polish docs",
      });
      expect(byTitle).toBeInstanceOf(Todo);
      expect(byTitle?.id).toBe(t3!.id);
    } finally {
      await ds.destroy();
    }
  });

  it("supports all OrmQueryReturnMode values, auto mode inference, mapRows: false, and SQL literal/comment/cast skipping", async () => {
    const allModes: readonly OrmQueryReturnMode[] = [
      "auto",
      "many",
      "one",
      "scalar",
      "count",
      "exists",
      "execute",
      "changes",
      "runResult",
      "void",
    ];
    expect(allModes).toHaveLength(10);

    @Repository(Todo)
    abstract class ModeTodoRepository extends CrudRepository<Todo, number> {
      @Query("SELECT * FROM todos ORDER BY id ASC", { mode: "many" })
      public listExplicitMany: () => Promise<Todo[]>;

      @Query("SELECT * FROM todos WHERE id = :id", {
        mode: "one",
        mapRows: false,
      })
      public findOneRaw: (params: {
        id: number;
      }) => Promise<Record<string, unknown> | null>;

      @Query("SELECT * FROM todos ORDER BY id ASC", {
        mode: "many",
        mapRows: false,
      })
      public listRaw: () => Promise<Record<string, unknown>[]>;

      @Query("SELECT title FROM todos WHERE id = $1", { mode: "scalar" })
      public getTitleScalar: (id: number) => Promise<string | null>;

      @Query("SELECT priority_score FROM todos WHERE id = $1", {
        mode: "scalar",
      })
      public getZeroScalar: (id: number) => Promise<number | null>;

      @Query("SELECT COUNT(*) AS total FROM todos WHERE completed = $1", {
        mode: "count",
      })
      public countByCompletedExplicit: (completed: boolean) => Promise<number>;

      @Query("SELECT COUNT(*) FROM todos WHERE completed = $1")
      public countCompletedAuto: (completed: boolean) => Promise<number>;

      @Query("SELECT 1 FROM todos WHERE title = :title LIMIT 1", {
        mode: "exists",
      })
      public existsByTitleExplicit: (params: {
        title: string;
      }) => Promise<boolean>;

      @Query(
        "SELECT EXISTS(SELECT 1 FROM todos WHERE title = :title) AS present",
      )
      public existsByTitleAuto: (params: { title: string }) => Promise<boolean>;

      @Query("UPDATE todos SET priority_score = :score WHERE id = :id", {
        mode: "changes",
      })
      public updateScoreChanges: (params: {
        id: number;
        score: number;
      }) => Promise<number>;

      @Query(
        "INSERT INTO todos (title, completed, priority_score, created_at) VALUES (:title, :completed, :score, :createdAt)",
        { mode: "runResult" },
      )
      public insertRunResult: (params: {
        title: string;
        completed: boolean;
        score: number;
        createdAt: string;
      }) => Promise<OrmQueryResult & { changes: number }>;

      @Query("DELETE FROM todos WHERE id = $1", { mode: "void" })
      public deleteVoid: (id: number) => Promise<void>;

      // Auto mode: UPDATE without explicit mode -> returns affectedRows
      @Query("/* auto write */ UPDATE todos SET title = 'returning' WHERE id = :id")
      public autoUpdateWithReturningLiteral: (params: {
        id: number;
      }) => Promise<number>;

      // Auto mode: leading SQL comment + SELECT + findOne* -> "one"
      @Query("-- leading comment\nSELECT * FROM todos WHERE title = $1")
      public findOneByTitleAuto: (title: string) => Promise<Todo | null>;

      // single: false overrides findOne* naming convention to "many"
      @Query("SELECT * FROM todos ORDER BY id ASC", { single: false })
      public findOneActuallyMany: () => Promise<Todo[]>;

      // INSERT ... RETURNING * returns hydrated row when single: true
      @Query(
        "INSERT INTO todos (title, completed, priority_score, created_at) VALUES ($1, $2, $3, $4) RETURNING *",
        { single: true },
      )
      public insertAndReturn: (
        title: string,
        completed: boolean,
        score: number,
        createdAt: string,
      ) => Promise<Todo | null>;

      // Repeated named placeholder + skipped literals/comments
      @Query(
        "SELECT * FROM todos WHERE (title LIKE :q OR title = ':notparam' OR title = 'it''s :ignored') /* :block $1 */ AND priority_score >= :min -- :line\n ORDER BY id ASC",
      )
      public searchWithRepeatedAndSkipped: (params: {
        q: string;
        min: number;
      }) => Promise<Todo[]>;

      // Out-of-order & repeated positional placeholders ($2, $1, $2)
      @Query(
        "SELECT * FROM todos WHERE priority_score >= $2 AND (title = $1 OR priority_score = $2) ORDER BY id ASC",
      )
      public findOutOfOrderPositional: (
        title: string,
        minScore: number,
      ) => Promise<Todo[]>;
    }

    const ds = new DataSource({
      type: "sqlite",
      database: ":memory:",
      entities: [Todo],
      synchronize: true,
    });
    await ds.initialize();

    try {
      const repo = ds.getDeclarativeRepository(ModeTodoRepository);
      const t1 = await repo.save({
        title: "Alpha",
        completed: false,
        priorityScore: 0,
      });
      const t2 = await repo.save({
        title: "Beta",
        completed: true,
        priorityScore: 7,
      });

      // many & mapRows: false
      expect((await repo.listExplicitMany()).map((t) => t.title)).toEqual([
        "Alpha",
        "Beta",
      ]);
      const rawOne = await repo.findOneRaw({ id: t2.id });
      expect(rawOne).not.toBeInstanceOf(Todo);
      expect(rawOne?.["priority_score"]).toBe(7);
      expect(rawOne?.["completed"]).toBe(1);
      const rawMany = await repo.listRaw();
      expect(rawMany).toHaveLength(2);
      expect(rawMany[0]).not.toBeInstanceOf(Todo);

      // scalar (including falsy 0 and missing row -> null)
      expect(await repo.getTitleScalar(t1.id)).toBe("Alpha");
      expect(await repo.getTitleScalar(999)).toBeNull();
      expect(await repo.getZeroScalar(t1.id)).toBe(0);

      // count (explicit & auto)
      expect(await repo.countByCompletedExplicit(true)).toBe(1);
      expect(await repo.countCompletedAuto(false)).toBe(1);

      // exists (explicit & auto EXISTS(...))
      expect(await repo.existsByTitleExplicit({ title: "Alpha" })).toBe(true);
      expect(await repo.existsByTitleExplicit({ title: "Nope" })).toBe(false);
      expect(await repo.existsByTitleAuto({ title: "Beta" })).toBe(true);
      expect(await repo.existsByTitleAuto({ title: "Nope" })).toBe(false);

      // changes & runResult & void
      expect(await repo.updateScoreChanges({ id: t1.id, score: 4 })).toBe(1);
      const nowIso = new Date().toISOString();
      const runRes = await repo.insertRunResult({
        title: "Gamma",
        completed: false,
        score: 9,
        createdAt: nowIso,
      });
      expect(runRes.affectedRows).toBe(1);
      expect(runRes.changes).toBe(1);
      expect(Number(runRes.lastInsertRowid)).toBeGreaterThan(0);

      // INSERT ... RETURNING *
      const returned = await repo.insertAndReturn("Delta", true, 12, nowIso);
      expect(returned).toBeInstanceOf(Todo);
      expect(returned?.title).toBe("Delta");
      expect(returned?.completed).toBe(true);
      expect(returned?.priorityScore).toBe(12);

      // auto write even when `'returning'` appears in a string literal
      expect(
        await repo.autoUpdateWithReturningLiteral({ id: t2.id }),
      ).toBe(1);
      const foundReturning = await repo.findOneByTitleAuto("returning");
      expect(foundReturning).toBeInstanceOf(Todo);
      expect(foundReturning?.id).toBe(t2.id);

      // single: false overrides findOne*
      expect(await repo.findOneActuallyMany()).toHaveLength(4);

      // Skipped literals/comments & out-of-order positional args
      const matched = await repo.searchWithRepeatedAndSkipped({
        q: "Alp%",
        min: 1,
      });
      expect(matched.map((t) => t.title)).toEqual(["Alpha"]);

      const ooo = await repo.findOutOfOrderPositional("Alpha", 4);
      expect(ooo.map((t) => t.title)).toEqual(["Alpha"]);

      // void mode
      expect(await repo.deleteVoid(t1.id)).toBeUndefined();
      expect(await repo.findById(t1.id)).toBeNull();
    } finally {
      await ds.destroy();
    }
  });

  it("translates SQL placeholders across sqlite, postgres, mysql, and mssql while preserving ::casts and dollar-quoted strings", async () => {
    @Repository(Todo)
    abstract class DialectTodoRepo extends CrudRepository<Todo, number> {
      @Query(
        "SELECT * FROM todos WHERE id = :id::integer AND completed = :completed AND title != ':lit' AND title != $$:dollar $1$$ AND priority_score >= :min",
      )
      public findComplexNamed: (params: {
        id: number;
        completed: boolean;
        min: number;
      }) => Promise<Todo[]>;

      @Query("SELECT * FROM todos WHERE completed = $1 AND title = $2")
      public findPositionalDollar: (
        completed: boolean,
        title: string,
      ) => Promise<Todo[]>;

      @Query("UPDATE todos SET completed = ? WHERE id = ?", {
        mode: "execute",
      })
      public updatePositionalQuestion: (
        completed: boolean,
        id: number,
      ) => Promise<number>;
    }

    const factory = compileOrmRepository(DialectTodoRepo);

    // PostgreSQL: $1, $2, $3 with ::integer and $$...$$ intact
    const pg = createRecordingDriver("postgres");
    const pgRepo = factory.createInstance({
      driver: pg.driver,
      dialect: "postgres",
    });
    await pgRepo.findComplexNamed({ id: 7, completed: true, min: 3 });
    await pgRepo.findPositionalDollar(false, "hi");
    const pgAffected = await pgRepo.updatePositionalQuestion(true, 7);
    expect(pgAffected).toBe(3);
    expect(pg.calls[0]!.sql).toBe(
      "SELECT * FROM todos WHERE id = $1::integer AND completed = $2 AND title != ':lit' AND title != $$:dollar $1$$ AND priority_score >= $3",
    );
    expect(pg.calls[0]!.params).toEqual([7, true, 3]);
    expect(pg.calls[1]!.sql).toBe(
      "SELECT * FROM todos WHERE completed = $1 AND title = $2",
    );
    expect(pg.calls[1]!.params).toEqual([false, "hi"]);
    expect(pg.calls[2]!.sql).toBe(
      "UPDATE todos SET completed = $1 WHERE id = $2",
    );
    expect(pg.calls[2]!.params).toEqual([true, 7]);

    // SQLite: ? placeholders
    const sq = createRecordingDriver("sqlite");
    const sqRepo = factory.createInstance({
      driver: sq.driver,
      dialect: "sqlite",
    });
    await sqRepo.findPositionalDollar(true, "ok");
    await sqRepo.findComplexNamed({ id: 2, completed: false, min: 1 });
    expect(sq.calls[0]!.sql).toBe(
      "SELECT * FROM todos WHERE completed = ? AND title = ?",
    );
    expect(sq.calls[1]!.sql).toBe(
      "SELECT * FROM todos WHERE id = ?::integer AND completed = ? AND title != ':lit' AND title != $$:dollar $1$$ AND priority_score >= ?",
    );

    // MySQL: ? placeholders
    const my = createRecordingDriver("mysql");
    const myRepo = factory.createInstance({
      driver: my.driver,
      dialect: "mysql",
    });
    await myRepo.findPositionalDollar(true, "my");
    await myRepo.updatePositionalQuestion(false, 5);
    expect(my.calls[0]!.sql).toBe(
      "SELECT * FROM todos WHERE completed = ? AND title = ?",
    );
    expect(my.calls[1]!.sql).toBe(
      "UPDATE todos SET completed = ? WHERE id = ?",
    );

    // MSSQL: @p1, @p2 placeholders
    const ms = createRecordingDriver("mssql");
    const msRepo = factory.createInstance({
      driver: ms.driver,
      dialect: "mssql",
    });
    await msRepo.findPositionalDollar(true, "ms");
    expect(ms.calls[0]!.sql).toBe(
      "SELECT * FROM todos WHERE completed = @p1 AND title = @p2",
    );
  });

  it("collects @Query declarations across inheritance chains and supports overriding base @Query and CRUD methods", async () => {
    abstract class BaseTodoRepo extends CrudRepository<Todo, number> {
      @Query("SELECT * FROM todos WHERE completed = $1 ORDER BY id ASC")
      public findByCompletedSql: (completed: boolean) => Promise<Todo[]>;

      @Query("SELECT * FROM todos ORDER BY id ASC")
      async listOrdered(): Promise<Todo[]> {
        return [];
      }
    }

    @Repository(Todo)
    abstract class ChildTodoRepo extends BaseTodoRepo {
      // Override parent @Query with DESC order
      @Query("SELECT * FROM todos ORDER BY id DESC")
      override async listOrdered(): Promise<Todo[]> {
        return [];
      }

      // Override base CRUD findAll with property-field @Query
      @Query("SELECT * FROM todos WHERE completed = 0 ORDER BY id ASC")
      public override findAll: () => Promise<Todo[]>;
    }

    // Copy-on-write: overriding in child must NOT mutate base metadata
    expect(getOrmQueryMetadata(BaseTodoRepo, "listOrdered")?.sql).toBe(
      "SELECT * FROM todos ORDER BY id ASC",
    );
    expect(getOrmQueryMetadata(ChildTodoRepo, "listOrdered")?.sql).toBe(
      "SELECT * FROM todos ORDER BY id DESC",
    );
    expect(getOrmQueryMetadata(ChildTodoRepo, "findByCompletedSql")?.sql).toBe(
      "SELECT * FROM todos WHERE completed = $1 ORDER BY id ASC",
    );

    const ds = new DataSource({
      type: "sqlite",
      database: ":memory:",
      entities: [Todo],
      synchronize: true,
    });
    await ds.initialize();

    try {
      const repo = ds.getDeclarativeRepository(ChildTodoRepo);
      await repo.saveMany([
        { title: "First", completed: false, priorityScore: 1 },
        { title: "Second", completed: true, priorityScore: 2 },
        { title: "Third", completed: false, priorityScore: 3 },
      ]);

      expect((await repo.findByCompletedSql(true)).map((t) => t.title)).toEqual([
        "Second",
      ]);
      expect((await repo.listOrdered()).map((t) => t.title)).toEqual([
        "Third",
        "Second",
        "First",
      ]);
      expect((await repo.findAll()).map((t) => t.title)).toEqual([
        "First",
        "Third",
      ]);
    } finally {
      await ds.destroy();
    }
  });

  it("integrates with OrmModule.forFeature, DI, @Span class/method stacking, and @Transactional rollbacks", async () => {
    DecoratorRegistry.clear("orm-repository");

    const recordedSpans: Array<{
      kind: string;
      method: string;
      inTx: boolean;
    }> = [];
    const META_TAG = Symbol("test:query_meta_tag");

    @Injectable()
    class TestSpanAspect
      implements MethodAspectHandler<{ kind?: string } | undefined>
    {
      constructor(private readonly ds: DataSource) {}

      async intercept(ctx: MethodAspectContext<{ kind?: string } | undefined>) {
        const result = await ctx.proceed();
        recordedSpans.push({
          kind: ctx.options?.kind ?? "INTERNAL",
          method: String(ctx.methodName),
          inTx: this.ds.driver.isInTransaction(),
        });
        return result;
      }
    }

      const Span = (options?: { kind?: string }) =>
        createMethodAspectDecorator(TestSpanAspect, options) as ClassDecorator &
          MethodDecorator &
          PropertyDecorator;

    @Span({ kind: "CLIENT" })
    @Repository(Todo)
    abstract class DiTodoRepository extends CrudRepository<Todo, number> {
      abstract findAllByCompleted(completed: boolean): Promise<Todo[]>;

      @Query("SELECT * FROM todos WHERE completed = $1 ORDER BY id ASC")
      public findByCompletedSql: (completed: boolean) => Promise<Todo[]>;

      @Query("SELECT * FROM todos WHERE id = :id", { mode: "one" })
      public findOneByIdSql: (params: { id: number }) => Promise<Todo | null>;

      @Transactional()
      @Span({ kind: "TX_INNER" })
      @Query("UPDATE todos SET completed = :completed WHERE id = :id", {
        mode: "execute",
      })
      public markCompletedSql: (params: {
        id: number;
        completed: boolean;
      }) => Promise<number>;

      @SetMetadata(META_TAG, "kept")
      @Query("SELECT COUNT(*) FROM todos", { mode: "count" })
      async countTagged(): Promise<number> {
        return 0;
      }
    }

    @Injectable()
    class TodoService {
      constructor(
        public readonly todos: DiTodoRepository,
        @InjectRepository(DiTodoRepository)
        public readonly todosByToken: DiTodoRepository,
      ) {}

      @Transactional()
      async updateAndFail(id: number): Promise<void> {
        await this.todos.markCompletedSql({ id, completed: true });
        throw new Error("force-rollback");
      }
    }

    @Module({
      imports: [
        OrmModule.forRoot({
          type: "sqlite",
          database: ":memory:",
          synchronize: true,
        }),
        OrmModule.forFeature([DiTodoRepository]),
      ],
      providers: [TestSpanAspect, TodoService],
    })
    class TodoTestModule {}

    const mod = await Test.createTestingModule({
      imports: [TodoTestModule],
    }).compile();
    await mod.init();

    try {
      const svc = mod.get(TodoService);
      expect(svc.todos).toBe(svc.todosByToken);
      expect(svc.todos).toBeInstanceOf(DiTodoRepository);

      const saved = await svc.todos.save({
        title: "DI Todo",
        completed: false,
        priorityScore: 5,
      });

      recordedSpans.length = 0;

      const open = await svc.todos.findByCompletedSql(false);
      expect(open).toHaveLength(1);
      expect(open[0]).toBeInstanceOf(Todo);

      const one = await svc.todos.findOneByIdSql({ id: saved.id });
      expect(one?.title).toBe("DI Todo");

      const updated = await svc.todos.markCompletedSql({
        id: saved.id,
        completed: true,
      });
      expect(updated).toBe(1);

      expect(await svc.todos.countTagged()).toBe(1);
      expect(MetadataRegistry.getOwn(META_TAG, svc.todos.countTagged)).toBe(
        "kept",
      );

      // Verify @Span({ kind: "CLIENT" }) wrapped all @Query properties and @Transactional ran inside tx
      expect(
        recordedSpans.find((s) => s.method === "findByCompletedSql"),
      ).toEqual({
        kind: "CLIENT",
        method: "findByCompletedSql",
        inTx: false,
      });
      expect(recordedSpans.find((s) => s.method === "findOneByIdSql")).toEqual({
        kind: "CLIENT",
        method: "findOneByIdSql",
        inTx: false,
      });
      expect(
        recordedSpans.find(
          (s) => s.method === "markCompletedSql" && s.kind === "CLIENT",
        ),
      ).toEqual({
        kind: "CLIENT",
        method: "markCompletedSql",
        inTx: false,
      });
      expect(
        recordedSpans.find(
          (s) => s.method === "markCompletedSql" && s.kind === "TX_INNER",
        ),
      ).toEqual({
        kind: "TX_INNER",
        method: "markCompletedSql",
        inTx: true,
      });

      // Reset to false, then test outer @Transactional rollback reverts @Query write
      await svc.todos.markCompletedSql({ id: saved.id, completed: false });
      await expect(svc.updateAndFail(saved.id)).rejects.toThrow(
        "force-rollback",
      );
      expect((await svc.todos.findOneByIdSql({ id: saved.id }))?.completed).toBe(
        false,
      );
    } finally {
      await mod.close();
    }

    // Also verify autoRegisterRepositories: true wires @Query repositories cleanly
    const autoMod = await Test.createTestingModule({
      imports: [
        OrmModule.forRoot({
          type: "sqlite",
          database: ":memory:",
          synchronize: true,
          autoRegisterRepositories: true,
        }),
      ],
      providers: [TestSpanAspect],
    }).compile();
    await autoMod.init();
    try {
      const autoRepo = autoMod.get(DiTodoRepository);
      const inserted = await autoRepo.save({
        title: "Auto DI Todo",
        completed: true,
        priorityScore: 1,
      });
      const done = await autoRepo.findByCompletedSql(true);
      expect(done).toHaveLength(1);
      expect(done[0]!.id).toBe(inserted.id);
    } finally {
      await autoMod.close();
    }
  });

  it("throws actionable errors for empty SQL, invalid mode, static member, missing named param, and wrong param shape", async () => {
    expect(() => Query("")).toThrow(/requires a non-empty SQL string/);
    expect(() => Query("   \n\t  ")).toThrow(/requires a non-empty SQL string/);
    expect(() =>
      Query("SELECT 1", { mode: "invalid_mode" as unknown as OrmQueryOptions["mode"] }),
    ).toThrow(/invalid mode "invalid_mode"/);

    // Static member rejection
    expect(() => {
      class BadStaticRepo {
        @Query("SELECT 1")
        static badStatic: () => Promise<unknown[]>;
      }
      void BadStaticRepo;
    }).toThrow(/cannot decorate static member "badStatic"/);

    @Repository(Todo)
    abstract class ErrorTodoRepo extends CrudRepository<Todo, number> {
      @Query("UPDATE todos SET completed = :completed WHERE id = :id", {
        mode: "execute",
      })
      public updateStatus: (params: {
        id: number;
        completed: boolean;
      }) => Promise<number>;
    }

    const ds = new DataSource({
      type: "sqlite",
      database: ":memory:",
      entities: [Todo],
      synchronize: true,
    });
    await ds.initialize();

    try {
      const repo = ds.getDeclarativeRepository(ErrorTodoRepo);

      await expect(
        repo.updateStatus({ id: 1 } as unknown as {
          id: number;
          completed: boolean;
        }),
      ).rejects.toThrow(/missing named parameter "completed"/);

      await expect(
        (repo.updateStatus as unknown as (a: number, b: boolean) => Promise<number>)(
          1,
          true,
        ),
      ).rejects.toThrow(/requires a parameter object/);

      await expect(
        (repo.updateStatus as unknown as (a: unknown) => Promise<number>)([
          1,
          true,
        ]),
      ).rejects.toThrow(/requires a parameter object/);
    } finally {
      await ds.destroy();
    }
  });
});
