"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// .local/catpaw-build/general/index.config.js
var index_config_exports = {};
__export(index_config_exports, {
  default: () => index_config_default
});
module.exports = __toCommonJS(index_config_exports);
var index_config_default = {
  "name": "cat-source 常规",
  "version": "1.2.0",
  "generatedAt": "2026-12-03T10:05:53.910Z",
  "profile": "general",
  "type": 3,
  "video": {
    "sites": [
      {
        "key": "nodejs_cat_omofun",
        "name": "OmoFun动漫",
        "type": 3,
        "api": "/spider/cat_omofun/3",
        "searchable": 1,
        "quickSearch": 1,
        "filterable": 1,
        "contentRating": "general",
        "genres": [
          "anime"
        ]
      }
    ]
  },
  "sites": {
    "list": [
      {
        "key": "nodejs_cat_omofun",
        "name": "OmoFun动漫",
        "type": 3,
        "api": "/spider/cat_omofun/3",
        "searchable": 1,
        "quickSearch": 1,
        "filterable": 1,
        "contentRating": "general",
        "genres": [
          "anime"
        ]
      }
    ]
  },
  "color": []
};
