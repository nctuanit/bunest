import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  type ExecutionContext,
} from "@bunest/core";
import { Can } from "@bunest/security/authz";
import { IdentityStore } from "../auth/identity.store";
import { DocumentPolicy } from "./document.policy";

function resolveDocId(context: ExecutionContext): [string] {
  const http = context.switchToHttp();
  const req = http.getRequest<{
    params?: Record<string, string>;
    url?: string;
  }>();
  if (req?.params?.id) {
    return [req.params.id];
  }
  const url = req?.url ?? "";
  const id = url.split("/").filter(Boolean).pop() ?? "";
  return [id];
}

@Controller("/documents", { tag: "documents" })
export class DocumentsController {
  constructor(private readonly store: IdentityStore) {}

  @Get(":id", { summary: "Read a document authorized by DocumentPolicy" })
  @Can(DocumentPolicy, "read", resolveDocId)
  findOne(@Param("id") id: string) {
    const doc = this.store.findDocument(id);
    if (!doc) throw new NotFoundException(`Document ${id} not found`);
    return doc;
  }

  @Patch(":id", { summary: "Update a document authorized by DocumentPolicy" })
  @Can(DocumentPolicy, "update", resolveDocId)
  update(@Param("id") id: string, @Body() body: { title: string }) {
    const updated = this.store.updateDocument(id, body.title);
    if (!updated) throw new NotFoundException(`Document ${id} not found`);
    return updated;
  }
}
