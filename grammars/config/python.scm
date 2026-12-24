((call function: (_) @_reader arguments: (argument_list . (string . (string_start) . (string_content) @config.key . (string_end) .) . (_)? @config.default)) @config.read
  (#any-of? @_reader "os.getenv" "os.environ.get" "environ.get")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((call function: (identifier) @_reader arguments: (argument_list . (string . (string_start) . (string_content) @config.key . (string_end) .))) @config.read
  (#eq? @_reader "getenv")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((subscript value: (_) @_map subscript: (string . (string_start) . (string_content) @config.key . (string_end) .)) @config.read
  (#any-of? @_map "os.environ" "environ")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
