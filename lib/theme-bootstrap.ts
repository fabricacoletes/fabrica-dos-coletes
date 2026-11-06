// Runs synchronously in <head>, before the browser paints page content.
export function themeBootstrapScript(userId:string|null){
 const key=userId?'fdc-theme-'+userId:null;
 const encoded=JSON.stringify(key).replace(/</g,'\\u003c');
 return `(function(){var theme="auto";try{var key=${encoded};var saved=key?localStorage.getItem(key):null;if(saved==="light"||saved==="dark")theme=saved;}catch(e){}var dark=theme==="dark"||(theme==="auto"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=dark?"dark":"light";})();`;
}
