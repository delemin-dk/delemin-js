// Compile-time checks (npm run lint): the parameters and results are typed from the OpenAPI document.
import { Delemin, type OperationParams, type OperationResult, type Schema } from "@delemin/sdk";

declare const d: Delemin;

export async function checks() {
  const company = await d.call("get_company", { cvr: "24256790" });
  const name: string | undefined = company.data.name;
  const r: Schema<"get_company_response"> = company;

  // @ts-expect-error cvr is required
  const p: OperationParams<"get_company"> = {};
  // @ts-expect-error unknown operation
  await d.call("get_compnay", {});

  await d.call("screen_companies", { municipalities: "751", employees_min: 100 });
  await d.call("get_ownership", { cvr: "24256790" });
  const ask: OperationResult<"ask"> = await d.ask("Hvilke selskaber i Aarhus har over 100 ansatte?");
  return [name, r, p, ask];
}
