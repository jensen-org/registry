((call_expression function: (scoped_identifier) @_reader arguments: (arguments . (string_literal . (string_content) @config.key .))) @config.read
  (#any-of? @_reader "std::env::var" "env::var" "std::env::var_os" "env::var_os")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((call_expression function: (field_expression value: (call_expression function: (scoped_identifier) @_reader arguments: (arguments . (string_literal . (string_content) @config.key .))) @config.read field: (field_identifier) @_fallback)) @config.default
  (#any-of? @_reader "std::env::var" "env::var" "std::env::var_os" "env::var_os")
  (#any-of? @_fallback "unwrap_or" "unwrap_or_else" "unwrap_or_default" "map_or" "map_or_else")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((call_expression function: (field_expression value: (call_expression function: (field_expression value: (call_expression function: (scoped_identifier) @_reader arguments: (arguments . (string_literal . (string_content) @config.key .))) @config.read field: (field_identifier) @_ok)) field: (field_identifier) @_fallback)) @config.default
  (#any-of? @_reader "std::env::var" "env::var" "std::env::var_os" "env::var_os")
  (#eq? @_ok "ok")
  (#any-of? @_fallback "unwrap_or" "unwrap_or_else" "unwrap_or_default" "map_or" "map_or_else")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((attribute_item (attribute arguments: (token_tree (identifier) @_name . "=" . (string_literal . (string_content) @config.key .)))) @config.read
  (#eq? @_name "env")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_]*$"))
((attribute_item (attribute arguments: (token_tree (identifier) @_name . "=" . (string_literal . (string_content) @config.key .) (identifier) @config.default))) @config.read
  (#eq? @_name "env")
  (#match? @config.default "^default_value")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((attribute_item (attribute arguments: (token_tree (identifier) @config.default (identifier) @_name . "=" . (string_literal . (string_content) @config.key .)))) @config.read
  (#eq? @_name "env")
  (#match? @config.default "^default_value")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
