// 繁體（台灣）→ 簡體，用來查騰訊詞向量。
// 先試「逐字轉換」（腳踏車→脚踏车），再試「台灣慣用詞轉換」（計程車→出租车）。
import * as OpenCC from 'opencc-js/t2cn';

export function makeConverter() {
  const byChar = OpenCC.Converter({ from: 'tw', to: 'cn' });
  const byPhrase = OpenCC.Converter({ from: 'twp', to: 'cn' });
  return (word) => [byChar(word), byPhrase(word)];
}
