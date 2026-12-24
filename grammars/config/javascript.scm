((member_expression object: (member_expression) @_env property: (property_identifier) @config.key) @config.read
  (#any-of? @_env "process.env" "import.meta.env"))
((subscript_expression object: (member_expression) @_env index: (string . (string_fragment) @config.key .)) @config.read
  (#any-of? @_env "process.env" "import.meta.env")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((call_expression function: (member_expression) @_reader arguments: (arguments . (string . (string_fragment) @config.key .))) @config.read
  (#eq? @_reader "Deno.env.get")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary_expression left: [(member_expression object: (member_expression) @_env property: (property_identifier) @config.key) @config.read (subscript_expression object: (member_expression) @_env index: (string . (string_fragment) @config.key .)) @config.read] operator: ["||" "??"]) @config.default
  (#any-of? @_env "process.env" "import.meta.env")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary_expression left: (binary_expression right: [(member_expression object: (member_expression) @_env property: (property_identifier) @config.key) @config.read (subscript_expression object: (member_expression) @_env index: (string . (string_fragment) @config.key .)) @config.read]) operator: ["||" "??"]) @config.default
  (#any-of? @_env "process.env" "import.meta.env")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((binary_expression left: (call_expression function: (member_expression) @_reader arguments: (arguments . (string . (string_fragment) @config.key .))) @config.read operator: ["||" "??"]) @config.default
  (#eq? @_reader "Deno.env.get")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((variable_declarator name: (object_pattern [(shorthand_property_identifier_pattern) @config.key (pair_pattern key: (property_identifier) @config.key)]) value: (member_expression) @_env) @config.read
  (#any-of? @_env "process.env" "import.meta.env"))
((variable_declarator name: (object_pattern [(object_assignment_pattern left: (shorthand_property_identifier_pattern) @config.key) (pair_pattern key: (property_identifier) @config.key value: (assignment_pattern))] @config.default) value: (member_expression) @_env) @config.read
  (#any-of? @_env "process.env" "import.meta.env")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
