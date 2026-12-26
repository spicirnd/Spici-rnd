// "Hey Fly High, …" typed or heard: drop the wake words before matching.
const { wake } = require("./wake.json");
const names = [...new Set(wake.map((w) => w.split(" ").slice(1).join(" ")))];
const prefix = new RegExp(
  "^(?:(?:(?:hey|hi|hello|okay|ok) )?(?:" + names.join("|") + ")|(?:హే |హాయ్ )?ఫ్లై హై|(?:हे |हाय )?फ्लाई हाई)[ ,]+",
  "i",
);
function translateCommand(s, platform = process.platform) {
  const command = s.trimStart().replace(prefix, "");
  if (/^type /i.test(command)) return command;
  const dictation = /^(?:likho|लिखो|టైప్ చేయి|టైప్ చేయ్|రాయి) +(.+)$/iu.exec(command);
  if (dictation) return "type " + dictation[1];
  const raw = command.trimEnd();
  const phrase = raw.replace(/[.!?।]+$/u, "").replace(/\s+/gu, " ");
  if (platform === "win32" &&
      /^(?:(?:open|launch|ఓపెన్) (?:the )?)?(?:file explorer|windows explorer|ఫైల్ ?ఎక్స్‌? ?ప్లోరర్|ఫైల్ ఎక్స్ప్లోరర్)(?:ని|ను| ను| ని)?(?: (?:open|తెరువు|తెరవండి|ఓపెన్|teruvu)(?: (?:చేయి|చెయ్యి|చేయండి|చేయ్|చెయ్|chey|cheyi|cheyyi|cheyandi))?)?$/iu.test(phrase))
    return "open files";
  if (/^(?:(?:కిందకి|కిందికి|క్రిందికి|దిగువకు|kindaki|kindiki) (?:scroll|స్క్రోల్)|(?:scroll|స్క్రోల్) (?:down|డౌన్|కిందకి|కిందికి|kindiki|kindaki))(?: (?:చేయి|చెయ్యి|చేయండి|చేయ్|చెయ్|chey|cheyi|cheyyi|cheyandi))?$/iu.test(phrase))
    return "scroll down";
  const exact = {
    "neeche karo": "scroll down",
    "upar karo": "scroll up",
    "agla tab": "next tab",
    "pichla tab": "previous tab",
    "numbers dikhao": "show numbers",
    "नंबर दिखाओ": "show numbers",
    "नीचे करो": "scroll down",
    "ऊपर करो": "scroll up",
    "naya tab": "new tab",
    "left click": "click",
    "left click karo": "click",
    "click karo": "click",
    "right click karo": "right click",
    "double click karo": "double click",
    "neeche scroll karo": "scroll down",
    "niche scroll karo": "scroll down",
    "scroll down karo": "scroll down",
    "upar scroll karo": "scroll up",
    "scroll up karo": "scroll up",
    "नीचे स्क्रॉल करो": "scroll down",
    "ऊपर स्क्रॉल करो": "scroll up",
    "राइट क्लिक करो": "right click",
    "लेफ्ट क्लिक करो": "click",
    "కిందికి స్క్రోల్ చేయి": "scroll down",
    "కిందికి స్క్రోల్ చేయండి": "scroll down",
    "కిందికి": "scroll down",
    "కిందకి": "scroll down",
    "kindiki": "scroll down",
    "kindiki scroll cheyi": "scroll down",
    "పైకి స్క్రోల్ చేయి": "scroll up",
    "పైకి స్క్రోల్ చేయండి": "scroll up",
    "పైకి": "scroll up",
    "paiki": "scroll up",
    "paiki scroll cheyi": "scroll up",
    "తదుపరి ట్యాబ్": "next tab",
    "తర్వాతి ట్యాబ్": "next tab",
    "తరువాతి ట్యాబ్": "next tab",
    "నెక్స్ట్ ట్యాబ్": "next tab",
    "ముందు ట్యాబ్": "previous tab",
    "కొత్త ట్యాబ్ తెరువు": "new tab",
    "కొత్త ట్యాబ్ తెరవండి": "new tab",
    "జూమ్ ఇన్": "zoom in",
    "జూమ్ అవుట్": "zoom out",
    "వెనక్కి వెళ్ళు": "go back",
    "ముందుకు వెళ్ళు": "go forward",
    "రీలోడ్ చేయి": "reload",
    "అన్‌డూ చేయి": "undo",
    "ఈ పేజీలో వెతుకు": "find",
    "మునుపటి ట్యాబ్": "previous tab",
    "కొత్త ట్యాబ్": "new tab",
    "నంబర్లు చూపించు": "show numbers",
    "క్లిక్ చేయి": "click",
    "లెఫ్ట్ క్లిక్ చేయి": "click",
    "రైట్ క్లిక్ చేయి": "right click",
    "డబుల్ క్లిక్ చేయి": "double click",
    "స్క్రీన్ షాట్ తీసుకో": "save a screenshot",
    "స్క్రీన్‌షాట్ తీసుకో": "save a screenshot",
  };
  const clean = raw.toLowerCase().replace(/[.!?।]+$/u, "");
  if (Object.hasOwn(exact, clean)) return exact[clean];
  // Win+D shows the desktop. Windows only: on a Mac, Cmd+D duplicates files.
  if (
    platform === "win32" &&
    /^(?:(?:windows|window|win)(?: ?\+ ?| )d(?: key| button)? (?:dabao|daba do|daba de|dabado|press karo|press kar do|press kar de)|(?:desktop|डेस्कटॉप|డెస్క్‌టాప్|డెస్క్టాప్) (?:dikhao|dikha do|dikhado|pe jao|par jao|दिखाओ|చూపించు|చూపించండి|chupinchu|chupinchandi)|(?:sab|sabhi|saari|sari|saare|sare|anni) (?:windows? )?minimi[sz]e (?:karo|kar do|kar de|chey+i?|cheyandi)|(?:all )?windows? minimi[sz]e (?:karo|kar do|kar de|chey+i?|cheyandi)|(?:అన్ని )?విండోస్? మినిమైజ్ (?:చేయి|చేయండి|చేయ్)|(?:sab|sabhi|saari|sari|saare|sare) windows? (?:ko )?minimi[sz]e (?:karo|kar do|kar de)|show (?:the )?desktop|go to (?:the )?desktop|minimi[sz]e (?:all|everything|the windows?|windows?)(?: windows)?)$/u.test(
      clean,
    )
  )
    return "press meta+d";
  return raw
    .replace(/ (?:open|ఓపెన్) (?:చేయ్|చెయ్|చెయ్యి|చేయండి|చేయి|cheyandi|cheyyi|chey)$/iu, " open cheyi")
    .replace(
      /^(?:ab |phir |अब |फिर |ఇప్పుడు |తర్వాత )?(notepad|(?:google )?chrome|calculator|settings|paint|vscode|edge|downloads?|documents?|pictures?|videos?|desktop folder|file explorer|files|कैलकुलेटर|(?:गूगल )?क्रोम|फाइल एक्सप्लोरर|फ़ाइल एक्सप्लोरर|डाउनलोड्स?|डॉक्यूमेंट्स?|पिक्चर्स|वीडियोज़|నోట్\s*‌?\s*ప్యాడ్|కాలిక్యులేటర్|(?:గూగుల్ )?క్రోమ్|సెట్టింగ్స్|పెయింట్|ఎడ్జ్|డౌన్\s*‌?\s*లోడ్స్?|డాక్యుమెంట్స్?|పిక్చర్స్|వీడియోస్|వీడియోలు|ఫైల్\s*ఎక్స్\s*‌?\s*ప్లోరర్|ఫైల్స్|డెస్క్\s*‌?\s*టాప్ ఫోల్డర్) (?:ko |को |ను |ని )?(kholo|khol lo|khol do|open karo|open kar do|open chey+i?|open cheyandi|kavali(?: open chey+i?)?|खोलो|खोल लो|खोल दो|teruvu|తెరువు|తెరవండి|ఓపెన్ చేయి|ఓపెన్ చేయండి|కావాలి(?: ఓపెన్ చేయి)?)[.!?।]?$/i,
      "open $1",
    )
    .replace(/^open (?:कैलकुलेटर|కాలిక్యులేటర్)$/, "open calculator")
    .replace(/^open (?:(?:गूगल )?क्रोम|(?:గూగుల్ )?క్రోమ్|google chrome)$/i, "open chrome")
    .replace(/^open నోట్\s*‌?\s*ప్యాడ్$/i, "open notepad")
    .replace(/^open సెట్టింగ్స్$/i, "open settings")
    .replace(/^open పెయింట్$/i, "open paint")
    .replace(/^open ఎడ్జ్$/i, "open edge")
    .replace(/^open (?:डाउनलोड्स?|డౌన్\s*‌?\s*లోడ్స్?|downloads?)$/i, "open downloads")
    .replace(/^open (?:डॉक्यूमेंट्स?|డాక్యుమెంట్స్?|documents?)$/i, "open documents")
    .replace(/^open (?:पिक्चर्स|పిక్చర్స్|pictures?)$/i, "open pictures")
    .replace(/^open (?:वीडियोज़|వీడియోస్|వీడియోలు|videos?)$/i, "open videos")
    .replace(/^open (?:फाइल एक्सप्लोरर|फ़ाइल एक्सप्लोरर|ఫైల్\s*ఎక్స్\s*‌?\s*ప్లోరర్|ఫైల్స్|file explorer)$/i, "open files")
    .replace(/^open (?:డెస్క్\s*‌?\s*టాప్ ఫోల్డర్|desktop folder)$/i, "open desktop")
    .replace(/^(likho|लिखो|type karo|టైప్ చేయి|రాయి|type cheyi) +/i, "type ")
    .replace(/^(?:(\d+) pe click karo|(\d+) (?:పై |meeda )?క్లిక్ చేయి|(\d+) meeda click cheyi)$/i, (_, a, b, c) => "click " + (a || b || c));
}
function search(s, previous) {
  let text = s
    .trim()
    .replace(prefix, "")
    .replace(/^you tube\b/i, "youtube");
  text = text.replace(/^(?:usmein|usme|ab) (youtube|google) /i, "$1 ");
  if (/^google chrome\b/i.test(text)) return;
  if (/^search (youtube|google)$/i.test(text)) return "query";
  const home =
    /^(?:open |launch )?(youtube|google|యూట్యూబ్|గూగుల్)(?: (?:ko |ను )?(?:kholo|khol do|open karo|open kar do|खोलो|తెరువు|ఓపెన్ చేయి))?[.!?]?$/i.exec(
      text,
    );
  if (home) {
    const site = /యూట్యూబ్|youtube/i.test(home[1]) ? "youtube" : "google";
    return "https://www." + site + ".com/";
  }
  const teSearch = /^(యూట్యూబ్|గూగుల్)(?:‌లో| లో|లో)? (.+?)(?: వెతుకు| సెర్చ్ చేయి)?$/i.exec(text);
  if (teSearch) {
    const site = teSearch[1] === "యూట్యూబ్" ? "youtube" : "google";
    text = site + " " + teSearch[2];
  }
  const reversed = /^search (?:for )?(.+?) on (youtube|google)$/i.exec(text);
  if (reversed) text = reversed[2] + " " + reversed[1];
  if (previous && !/^(?:search )?(youtube|google)\b/i.test(text)) {
    const follow =
      /^(?:ab )?(?:usmein |usme |wahan )?(?:search (?:for )?(.+)|(.+?) search (?:karo|kar do))$/i.exec(
        text,
      );
    if (follow) text = previous + " " + (follow[1] || follow[2]);
  }
  const match =
    /^(?:search )?(youtube|google)(?: par| pe| mein| me| for)? (.+)$/i.exec(
      text,
    );
  if (!match) return;
  if (/^(?:search|search karo|search kar do)$/i.test(match[2])) return "query";
  const query = match[2]
    // "YouTube kholo aur lofi music search karo": opening the site is not
    // part of what to search for.
    .replace(
      /^(?:ko )?(?:kholo|khol do|khol ke|kholke|open karo|open kar do|open karke|खोलो|खोल दो|खोलकर)(?: (?:aur|and|then|phir|और|फिर))? /i,
      "",
    )
    .replace(/^search (?:for )?/i, "")
    .replace(/ search (?:karo|kar do)$/i, "")
    .trim();
  const yt = match[1].toLowerCase() === "youtube";
  const what = query
    // "…aur usme X": usme only says where, in the site just opened.
    .replace(
      /^(?:usmein|usme|uspe|us par|us pe|wahan|wahaan|उसमें|उसपे|वहां|वहाँ) /i,
      "",
    )
    // "lofi music chalao": the verb is not part of the search.
    .replace(
      / (?:kholo|khol do|open karo|open kar do|chalao|chala do|play karo|play kar do|lagao|laga do|dikhao|dikha do|dhundo|dhoondo|search karo|search kar do|खोलो|खोल दो|चलाओ|लगाओ|दिखाओ|ढूंढो)$/i,
      "",
    )
    .trim();
  if (!what || what.length > 300) return "query";
  // "yashudeveloper channel kholo": a search for channels only, so the
  // channel is the first result even when its handle is spelled differently.
  const channel = yt
    ? /^(?:open )?(.+?) (?:ka |ki |का |की )?(?:channel|चैनल)$/i.exec(what)
    : null;
  if (channel)
    return (
      "https://www.youtube.com/results?search_query=" +
      encodeURIComponent(channel[1].toWellFormed()) +
      "&sp=EgIQAg%253D%253D"
    );
  return (
    (yt
      ? "https://www.youtube.com/results?search_query="
      : "https://www.google.com/search?q=") +
    encodeURIComponent(what.toWellFormed())
  );
}
// "Notepad kholo aur usme hello likho" → ["Notepad kholo", "usme hello likho"].
// Only the first joining word splits, and the caller checks that the first
// part is a whole command of its own. Text to type is never split.
const joiner =
  /,?\s+(?:aur phir|aur fir|and then|uske baad|iske baad|aur|and|phir|fir|then|और फिर|उसके बाद|और|फिर|మరియు|తర్వాత|ఆ తర్వాత)\s+/i;
function splitCommand(s) {
  const command = s.trim().replace(prefix, "");
  if (/^(?:type|likho|लिखो|type karo|టైప్ చేయి|టైప్ చేయ్|రాయి) /i.test(command)) return [command];
  // A spoken "khol ke" joins the launch to the work inside the app.
  // Keep the rest intact, including source code, punctuation and case.
  const linked =
    /^(.{1,85}?)\s+(?:khol ?ke|khol ?kar|open kar ?ke|खोल ?के|खोलकर|ओपन कर ?के)[, ]+(?:aur |फिर |और )?(.+)$/isu.exec(
      command,
    );
  if (linked && !joiner.test(linked[1]))
    return [linked[1] + " kholo", linked[2]];
  const separated =
    /^((?:(?:open|launch|start) [^,।\n]{1,75}?|[^,।\n]{1,75}? (?:kholo|khol (?:do|de|lo)|open karo|खोलो|खोल (?:दो|दे|लो))))(?:[,।]\s*|\.\s+|\s+(?=usme(?:in)? |uske andar |उसमें |उसके अंदर ))(?!(?:and |aur |then |phir |फिर |और ))(.+)$/isu.exec(
      command,
    );
  if (separated && !joiner.test(separated[1]) && !/^\s/.test(separated[2]))
    return [separated[1], separated[2]];
  const at = joiner.exec(command);
  if (!at || !at.index) return [command];
  const rest = command.slice(at.index + at[0].length).trim();
  return rest ? [command.slice(0, at.index), rest] : [command];
}
// A later command that only makes sense after the current one.
const followUp =
  /^(?:phir|fir|then|and then|aur phir|uske baad|iske baad|फिर|उसके बाद) +(.+)$/i;
// Dictation uses Windows speech through PowerShell. On a Mac, voice goes to the
// bar, which turns speech into text with local Whisper or a live model.
function dictationFor(op, direct, platform = process.platform) {
  if (op !== "dictate" && (op !== "voice" || direct)) return "";
  if (platform === "win32") return "windows";
  return op === "dictate" ? "unavailable" : "";
}
module.exports = {
  translateCommand,
  search,
  splitCommand,
  followUp,
  dictationFor,
};
