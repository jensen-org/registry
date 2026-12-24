((function_call_expression function: (name) @_reader arguments: (arguments . (argument [(string . (string_content) @config.key .) (encapsed_string . (string_content) @config.key .)]))) @config.read
  (#eq? @_reader "getenv")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((subscript_expression (variable_name) @_map [(string . (string_content) @config.key .) (encapsed_string . (string_content) @config.key .)]) @config.read
  (#any-of? @_map "$_ENV" "$_SERVER")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary_expression left: (function_call_expression function: (name) @_reader arguments: (arguments . (argument [(string . (string_content) @config.key .) (encapsed_string . (string_content) @config.key .)]))) @config.read operator: ["||" "??"]) @config.default
  (#eq? @_reader "getenv")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary_expression left: (subscript_expression (variable_name) @_map [(string . (string_content) @config.key .) (encapsed_string . (string_content) @config.key .)]) @config.read operator: ["||" "??"]) @config.default
  (#any-of? @_map "$_ENV" "$_SERVER")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
