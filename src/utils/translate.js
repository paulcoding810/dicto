export function parseResult(result) {
  const {
    sentences,
    dict,
    synsets,
    definitions: definitionList,
    examples: exampleList,
    src,
    engine,
  } = result
  // Google returns one entry per sentence, plus one for the pronunciation
  const parts = sentences?.filter((s) => s.trans != null) ?? []
  const trans = parts.map((s) => s.trans).join('') || undefined
  const orig = parts.map((s) => s.orig).join('') || undefined
  const translit = sentences?.find((s) => s.src_translit)?.src_translit

  const definitions = definitionList?.[0]?.entry?.map((def) => ({
    gloss: def?.gloss,
    example: def?.example,
    synonyms:
      synsets?.[0]?.entry?.find((e) => e.definition_id === def?.definition_id)?.synonym || [],
  }))
  const examples = exampleList?.example?.map((ex) => ex.text)
  return {
    trans,
    dict,
    orig,
    translit,
    examples,
    definitions,
    src,
    ...(engine && { engine }),
  }
}
