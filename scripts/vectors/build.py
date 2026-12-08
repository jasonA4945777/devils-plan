"""
從騰訊 AI Lab 中文詞向量（輕量版）產生網站用的靜態詞向量檔。

輸出（放在 public/vectors/）：
  words.txt   每行一個詞（簡體，依詞頻排序），第 i 行對應第 i 個向量
  vectors.bin int8 量化、已正規化的向量，連續存放（N × DIM）
  meta.json   { dim, count, source, scale }

在 GitHub Actions 上執行（沙盒連不到 Hugging Face），見 .github/workflows/build-vectors.yml。
用法：python build.py <word2vec.bin> <輸出資料夾> [最多詞數]
"""
import json
import os
import re
import sys

import numpy as np


def read_word2vec_bin(path, limit=None):
    with open(path, 'rb') as f:
        header = f.readline().decode('utf-8').split()
        count, dim = int(header[0]), int(header[1])
        if limit:
            count = min(count, limit)
        words, vecs = [], np.empty((count, dim), dtype=np.float32)
        row_bytes = dim * 4
        for i in range(count):
            raw = bytearray()
            while True:
                ch = f.read(1)
                if ch == b' ':
                    break
                if ch != b'\n':
                    raw += ch
            words.append(raw.decode('utf-8', errors='replace'))
            vecs[i] = np.frombuffer(f.read(row_bytes), dtype=np.float32)
        return words, vecs


def read_word2vec_txt(path, limit=None):
    with open(path, encoding='utf-8', errors='replace') as f:
        count, dim = map(int, f.readline().split())
        limit = min(count, limit or count)
        words, vecs = [], []
        for line in f:
            parts = line.rstrip().split(' ')
            if len(parts) != dim + 1:
                continue
            words.append(parts[0])
            vecs.append(np.asarray(parts[1:], dtype=np.float32))
            if len(words) >= limit:
                break
        return words, np.stack(vecs)


CJK = re.compile(r'^[一-鿿]+$')


def main():
    src, out = sys.argv[1], sys.argv[2]
    limit = int(sys.argv[3]) if len(sys.argv) > 3 else 200000
    # 原始檔依詞頻排序；先多讀一些，過濾掉非中文後再取前 limit 個
    reader = read_word2vec_txt if src.endswith('.txt') else read_word2vec_bin
    words, vecs = reader(src, limit * 2)
    print('source', len(words), 'words, dim', vecs.shape[1])
    keep = [i for i, w in enumerate(words) if CJK.match(w) and len(w) <= 8][:limit]
    words = [words[i] for i in keep]
    vecs = vecs[keep]
    vecs /= np.linalg.norm(vecs, axis=1, keepdims=True) + 1e-12
    scale = 127 / np.abs(vecs).max()
    q = np.clip(np.round(vecs * scale), -127, 127).astype(np.int8)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'words.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(words))
    q.tofile(os.path.join(out, 'vectors.bin'))
    with open(os.path.join(out, 'meta.json'), 'w') as f:
        json.dump({'dim': int(vecs.shape[1]), 'count': len(words), 'scale': float(scale),
                   'source': os.environ.get('VECTOR_SOURCE', os.path.basename(src))}, f)
    print('kept', len(words), 'scale', scale)


if __name__ == '__main__':
    main()
