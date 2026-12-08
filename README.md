# 關聯字 Hidden Word

改編自《魔鬼的計謀：死亡房間》（The Devil's Plan: Dead Again）第 5 集的「Hidden Word」遊戲。
核心是一個**中文詞語關聯度（語意相似度）引擎**：輸入兩個詞，算出 0～100% 的相似度。

## 功能

- **相似度實驗室**：輸入一個目標詞和一串詞，看各自的相似度百分比。
- **對戰電腦**：電腦會自己出提示、也會根據你的提示反推你的秘密詞（三種難度）。
- **雙人對戰**：同一台裝置輪流玩，換人時會有「交給下一位」的遮蔽畫面。

## 遊戲規則（目前版本）

1. 每位玩家選一個信封（5 個名詞），每回合從中選一個當秘密詞，兩回合不能重複。
2. 守方一個一個給提示詞，每個提示詞顯示與秘密詞的相似度。提示詞不能是秘密詞，也不能包含秘密詞。
3. 某個提示達到 **95%**，或提示給滿 **9 個**，出題結束。
4. 攻方分三階段猜，各猜一次：第 1 階段看到前 1/3 提示、第 2 階段看到前 2/3、第 3 階段看到全部。
5. 第 1／2／3 階段猜中，攻方得 **6／3／1** 分；每猜錯一次，守方依序得 **1／2／3** 分。
6. 共兩回合，**第 2 回合分數加倍**。

規則數字都集中在 `src/game/rules.js` 的 `DEFAULT_CONFIG`，可以直接調整。
節目的部分細節（例如階段怎麼切、「機會」第二次作答）公開資料不完整，這裡是合理的推測版本。

## 相似度怎麼算

- 模型：[BAAI bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5)（ONNX 版 `Xenova/bge-small-zh-v1.5`，約 25 MB），
  透過 [transformers.js](https://github.com/huggingface/transformers.js) **在瀏覽器內執行**，不需要伺服器、API 或金鑰。
  第一次開啟會下載模型，之後瀏覽器會快取。
- 換算：模型的餘弦相似度 0.30 以下算 0%，0.90 以上算 100%，中間線性換算（`src/engine/calibration.js`）。
  參考值：蘋果／水果 ≈ 75%、醫生／醫院 ≈ 76%、貓／貓咪 ≈ 99%、蘋果／天空 ≈ 0%。
- 引擎（`src/engine/similarity.js`）不綁定模型，之後可以換成更大的模型或付費 API。

## 開發

```bash
npm install
npm run dev      # 本機開發，開 http://localhost:5173
npm test         # 單元測試（規則、計分、電腦玩家）
npm run build    # 輸出靜態網站到 dist/
```

自架模型（不連 Hugging Face）：把模型檔放到 `public/models/Xenova/bge-small-zh-v1.5/`，網址加上 `?localModels=1`。

## 部署

推到 `main` 後，GitHub Actions 會自動測試並部署到 GitHub Pages。
第一次需要到 repo 的 **Settings → Pages → Source** 選 **GitHub Actions**。

## 檔案結構

```
src/
  engine/   相似度引擎、校正、瀏覽器載入模型
  game/     遊戲規則與計分（純邏輯）
  ai/       電腦玩家（出提示、反推秘密詞）
  data/     信封題庫與詞彙庫
  main.js   介面
test/       單元測試
```
