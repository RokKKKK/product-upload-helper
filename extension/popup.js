import { APP_URL } from './config.js';
import { extractProduct } from './extract.js';

const $go = document.getElementById('go');
const $msg = document.getElementById('msg');
const say = (t, err) => { $msg.textContent = t; $msg.className = err ? 'err' : ''; };
// 하위 주소(world.taobao.com, item.taobao.com, detail.1688.com 등)도 모두 포함
const SHOPS = /(^|\.)(taobao\.com|tmall\.com|1688\.com)$/;
// 상품 하나의 화면인지: 주소에 item·detail·offer·product가 있거나 id= 가 붙어 있음
const isItemPage = u => /item|detail|offer|product/i.test(u.pathname) || u.searchParams.has('id');

$go.addEventListener('click', async () => {
  $go.disabled = true; say('상품 정보를 읽고 있어요…');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab.url);
    if (!SHOPS.test(url.hostname)) { say('타오바오 상품 화면에서 눌러 주세요.', true); $go.disabled = false; return; }
    if (!isItemPage(url)) { say('상품 하나를 눌러 들어간 화면에서 눌러 주세요.', true); $go.disabled = false; return; }
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractProduct });
    if (!result?.name) throw new Error('empty');
    // 담은 정보는 주소 뒤(#)에 붙여 넘겨요. 서버로 가지 않고 도우미 화면에서만 읽어요.
    const data = encodeURIComponent(JSON.stringify(result));
    await chrome.tabs.create({ url: `${APP_URL}#import=${data}` });
    window.close();
  } catch {
    say('상품 정보를 읽지 못했어요. 도우미 화면에서 직접 넣어 주세요.', true);
    $go.disabled = false;
  }
});
