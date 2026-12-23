chrome.action.onClicked.addListener(async tab=>{
  if (!tab.id) return;
  try {
    await chrome.action.setBadgeText({tabId:tab.id,text:''});
    if (!/^https?:\/\//i.test(tab.url || '')) throw Error();
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['guide.js']});
  } catch {
    await chrome.action.setBadgeText({tabId:tab.id,text:'N/A'}).catch(()=>{});
  }
});
