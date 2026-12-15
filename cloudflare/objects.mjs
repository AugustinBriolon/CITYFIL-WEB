/** Kept in the European Union, beside the database and the runners; `wrangler dev` has no jurisdictions. */
export function theOne(namespace, env, name = "one") {
  return (env.JURISDICTION ? namespace.jurisdiction(env.JURISDICTION) : namespace).getByName(name);
}
