// npx tsx examples/company.ts   (DELEMIN_API_KEY=dlm_… in the environment)
import { Delemin, DeleminError } from "@delemin/sdk";

const delemin = new Delemin(); // reads DELEMIN_API_KEY

try {
  const hits = await delemin.searchCompanies("Novo Nordisk");
  for (const c of hits.data.results ?? []) console.log(c.cvr, c.name);

  const { result, response } = await delemin.callWithResponse("get_company", { cvr: "24256790" });
  console.log(result.data.name, `– ${response.credits} credits, ${response.rateLimit.remaining} calls left this month`);

  // Any operation in the OpenAPI document, typed by its operationId:
  const statements = await delemin.call("get_financials", { cvr: "24256790" });
  console.log(statements.data);
} catch (err) {
  if (err instanceof DeleminError) console.error(err.status, err.code, err.message);
  else throw err;
}
