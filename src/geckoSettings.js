// Firefox's add-on settings. Selected text goes to Google (and DeepL when chosen) to be
// translated and spoken, which Firefox counts as website content leaving the browser;
// saved words, sentences and pages stay on the computer.
export function geckoSettings(id) {
  return {
    id,
    data_collection_permissions: { required: ['websiteContent'] },
  }
}
