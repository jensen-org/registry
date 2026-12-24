((method_invocation object: (identifier) @_class name: (identifier) @_method arguments: (argument_list . (string_literal . (string_fragment) @config.key .))) @config.read
  (#eq? @_class "System")
  (#eq? @_method "getenv")
  (#match? @config.key "^[A-Za-z_][A-Za-z0-9_.-]*$"))
((annotation name: (identifier) @_name arguments: (annotation_argument_list . (string_literal . (string_fragment) @config.key .) .)) @config.read
  (#eq? @_name "Value")
  (#match? @config.key "^\\$\\{[^}:]+(:[^}]*)?\\}$")
  (#set! config.pattern "^\\$\\{(?P<key>[^}:]+)(?P<default>:[^}]*)?\\}$"))
