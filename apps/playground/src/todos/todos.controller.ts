import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from "@bunest/core";
import { Todo } from "./todo.entity";
import { TodosService } from "./todos.service";
import { UpdateTodoDto } from "./update-todo.dto";

@Controller("/todos", { tag: "todos" })
export class TodosController {
  constructor(private readonly todosService: TodosService) {}

  @Get({ summary: "List all todos" })
  list(): Promise<Todo[]> {
    return this.todosService.findAll();
  }

  @Get("template", { summary: "Get default todo schema template" })
  getTemplate(): Todo {
    return this.todosService.getTemplate();
  }

  @Get(":id", { summary: "Get a todo by ID" })
  getOne(@Param("id", ParseIntPipe) id: number): Promise<Todo> {
    return this.todosService.findOne(id);
  }

  @Post({ summary: "Create a new todo" })
  create(@Body() dto: Todo): Promise<Todo> {
    return this.todosService.create(dto);
  }

  @Patch(":id", { summary: "Update a todo" })
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateTodoDto,
  ): Promise<Todo> {
    return this.todosService.update(id, dto);
  }

  @Delete(":id", { summary: "Delete a todo", status: HttpStatus.NO_CONTENT })
  remove(@Param("id", ParseIntPipe) id: number): Promise<void> {
    return this.todosService.remove(id);
  }
}
