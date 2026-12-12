(function(){
var btn=document.getElementById("lang"),els=[].slice.call(document.querySelectorAll("[data-hi]"));
els.forEach(function(e){e.dataset.en=e.innerHTML});
function set(l){var h=l==="hi";els.forEach(function(e){e.innerHTML=h?e.dataset.hi:e.dataset.en});[].forEach.call(document.querySelectorAll("img[data-hi-src]"),function(i){i.dataset.enSrc=i.dataset.enSrc||i.getAttribute("src");i.setAttribute("src",h?i.dataset.hiSrc:i.dataset.enSrc)});btn.textContent=h?"English":"हिन्दी";document.documentElement.lang=l;try{localStorage.setItem("hl.lang",l)}catch(e){}}
btn.onclick=function(){set(document.documentElement.lang==="hi"?"en":"hi")};
window.hlText=function(en,hi){return document.documentElement.lang==="hi"?hi:en};
var s="";try{s=localStorage.getItem("hl.lang")}catch(e){}
if(location.hash==="#hi"||(s==="hi"&&location.hash!=="#en"))set("hi");
})();
