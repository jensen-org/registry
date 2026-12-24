((call receiver: (constant) @_map method: (identifier) @_method arguments: (argument_list . (string . (string_content) @config.key .) . (_)? @config.default)) @config.read
  (#eq? @_map "ENV")
  (#eq? @_method "fetch")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((element_reference object: (constant) @_map . (string . (string_content) @config.key .)) @config.read
  (#eq? @_map "ENV")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary left: (element_reference object: (constant) @_map . (string . (string_content) @config.key .)) @config.read operator: "||") @config.default
  (#eq? @_map "ENV")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
